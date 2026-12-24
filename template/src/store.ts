import { mkdir, open, readFile, rename, rm, stat, unlink, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";

/**
 * The example's local state: notes in one JSON file. This file is the part
 * you replace. What is worth keeping is the shape: a directory resolved the
 * same way on every OS, writes that cannot leave half a file, and errors
 * that are already sentences.
 */

export interface Note {
  id: number;
  text: string;
  tags: string[];
  /** ISO 8601 UTC. */
  createdAt: string;
}

interface NotesFile {
  version: 1;
  nextId: number;
  notes: Note[];
}

/** An error whose message is safe and useful to hand to the model as is. */
export class StoreError extends Error {
  override name = "StoreError";
}

export const MAX_NOTES = 1000;

/** A lock older than this was left behind by a process that died holding it. A write takes milliseconds. */
const LOCK_STALE_MS = 5000;
/** Longer than the stale window, so a waiter outlasts a dead process's lock instead of giving up on it. */
const LOCK_WAIT_MS = 8000;

/**
 * Where the notes live: $EXAMPLE_SERVER_DATA_DIR if set, otherwise
 * $XDG_DATA_HOME/example-server, %LOCALAPPDATA%\example-server on Windows,
 * and ~/.local/share/example-server everywhere else.
 *
 * A leading "~" in the variable is expanded, because MCP client configs pass
 * env values through without a shell. A relative path is refused, and a
 * relative XDG_DATA_HOME is ignored as the XDG spec requires: a server's
 * working directory is whatever the client happened to start it in.
 */
export function defaultDataDir(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
  home: string = homedir(),
): string {
  const explicit = env.EXAMPLE_SERVER_DATA_DIR;
  if (explicit) {
    if (explicit === "~") return home;
    if (explicit.startsWith("~/") || (platform === "win32" && explicit.startsWith("~\\"))) {
      return join(home, explicit.slice(2));
    }
    if (!isAbsolute(explicit)) {
      throw new Error(`EXAMPLE_SERVER_DATA_DIR is "${explicit}". It has to be an absolute path, or start with ~/.`);
    }
    return explicit;
  }
  const xdg = env.XDG_DATA_HOME;
  const base =
    xdg && isAbsolute(xdg)
      ? xdg
      : platform === "win32" && env.LOCALAPPDATA
        ? env.LOCALAPPDATA
        : join(home, ".local", "share");
  return join(base, "example-server");
}

function isNote(value: unknown): value is Note {
  if (typeof value !== "object" || value === null) return false;
  const note = value as Record<string, unknown>;
  return (
    Number.isInteger(note.id) &&
    typeof note.text === "string" &&
    typeof note.createdAt === "string" &&
    Array.isArray(note.tags) &&
    note.tags.every((tag) => typeof tag === "string")
  );
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const codeOf = (error: unknown): string | undefined => (error as NodeJS.ErrnoException).code;

export class NoteStore {
  readonly file: string;
  readonly #lock: string;

  constructor(readonly dir: string) {
    this.file = join(dir, "notes.json");
    this.#lock = `${this.file}.lock`;
  }

  /** Every note, oldest first. */
  async list(): Promise<Note[]> {
    return (await this.#read()).notes;
  }

  async add(text: string, tags: readonly string[], now: Date): Promise<Note> {
    return this.#exclusive(async () => {
      const data = await this.#read();
      if (data.notes.length >= MAX_NOTES) {
        throw new StoreError(`There are already ${MAX_NOTES} notes, which is the limit. Delete some first.`);
      }
      const note: Note = { id: data.nextId, text, tags: [...tags], createdAt: now.toISOString() };
      await this.#write({ version: 1, nextId: data.nextId + 1, notes: [...data.notes, note] });
      return note;
    });
  }

  /** Removes one note and returns it, or null if there was no such note. */
  async remove(id: number): Promise<Note | null> {
    return this.#exclusive(async () => {
      const data = await this.#read();
      const found = data.notes.find((note) => note.id === id);
      if (!found) return null;
      await this.#write({ ...data, notes: data.notes.filter((note) => note.id !== id) });
      return found;
    });
  }

  async #read(): Promise<NotesFile> {
    let text: string;
    try {
      text = await readFile(this.file, "utf8");
    } catch (error) {
      if (codeOf(error) === "ENOENT") return { version: 1, nextId: 1, notes: [] };
      throw new StoreError(`Could not read the notes file at ${this.file}: ${codeOf(error) ?? "unknown error"}.`);
    }
    try {
      const parsed = JSON.parse(text) as Partial<Record<keyof NotesFile, unknown>>;
      const { version, nextId, notes } = parsed;
      if (version === 1 && Number.isInteger(nextId) && (nextId as number) >= 1 && Array.isArray(notes) && notes.every(isNote)) {
        return parsed as NotesFile;
      }
    } catch {
      // Fall through to the one message for every kind of unreadable file.
    }
    throw new StoreError(`The notes file at ${this.file} is not one this version wrote. Move it aside to start again.`);
  }

  /** Write beside the file and rename over it, so a crash cannot leave half a file. */
  async #write(data: NotesFile): Promise<void> {
    const temp = `${this.file}.${process.pid}.tmp`;
    try {
      await writeFile(temp, `${JSON.stringify(data, null, 2)}\n`, { mode: 0o600 });
      await rename(temp, this.file);
    } catch (error) {
      await rm(temp, { force: true }).catch(() => undefined);
      throw new StoreError(`Could not write the notes file at ${this.file}: ${codeOf(error) ?? "unknown error"}.`);
    }
  }

  /**
   * One writer at a time, across processes: two clients often run the same
   * server against the same directory. The lock is a file created with the
   * exclusive flag, which is atomic on every platform Node runs on.
   */
  async #exclusive<T>(work: () => Promise<T>): Promise<T> {
    const unusable = (error: unknown) =>
      new StoreError(`Could not write to the notes directory ${this.dir}: ${codeOf(error) ?? "unknown error"}.`);
    await mkdir(this.dir, { recursive: true, mode: 0o700 }).catch((error: unknown) => {
      throw unusable(error);
    });
    const deadline = Date.now() + LOCK_WAIT_MS;
    for (;;) {
      try {
        await (await open(this.#lock, "wx")).close();
        break;
      } catch (error) {
        // Windows reports EPERM for a lock file another process is deleting.
        // Anywhere else EPERM means what it says, and waiting will not help.
        const contended = codeOf(error) === "EEXIST" || (codeOf(error) === "EPERM" && process.platform === "win32");
        if (!contended) throw unusable(error);
        // Two waiters can take over the same stale lock at the same instant.
        // That needs a crash and a race together; when it matters, use SQLite.
        const age = await stat(this.#lock).then((s) => Date.now() - s.mtimeMs, () => 0);
        if (age > LOCK_STALE_MS) await unlink(this.#lock).catch(() => undefined);
        else if (Date.now() > deadline) {
          throw new StoreError(`The notes file at ${this.file} is busy. Try again in a moment.`);
        } else await sleep(10 + Math.random() * 30);
      }
    }
    try {
      return await work();
    } finally {
      await unlink(this.#lock).catch(() => undefined);
    }
  }
}
