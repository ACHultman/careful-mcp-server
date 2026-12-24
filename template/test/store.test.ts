import { readdirSync } from "node:fs";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { NoteStore, defaultDataDir } from "../src/store.js";
import { scratch } from "./helpers.js";

describe("where the notes live", () => {
  const home = "/home/ada";

  it("uses the variable when it is an absolute path", () => {
    expect(defaultDataDir({ EXAMPLE_SERVER_DATA_DIR: "/srv/notes" }, "linux", home)).toBe("/srv/notes");
  });

  it("expands a leading ~, because client configs do not go through a shell", () => {
    expect(defaultDataDir({ EXAMPLE_SERVER_DATA_DIR: "~/notes" }, "linux", home)).toBe(join(home, "notes"));
    expect(defaultDataDir({ EXAMPLE_SERVER_DATA_DIR: "~" }, "linux", home)).toBe(home);
    expect(defaultDataDir({ EXAMPLE_SERVER_DATA_DIR: "~\\notes" }, "win32", home)).toBe(join(home, "notes"));
  });

  it("refuses a relative path instead of writing wherever the client started it", () => {
    expect(() => defaultDataDir({ EXAMPLE_SERVER_DATA_DIR: "notes" }, "linux", home)).toThrow(/absolute path/);
  });

  it("follows XDG_DATA_HOME only when it is absolute, as the XDG spec says", () => {
    expect(defaultDataDir({ XDG_DATA_HOME: "/data" }, "linux", home)).toBe(join("/data", "example-server"));
    expect(defaultDataDir({ XDG_DATA_HOME: "data" }, "linux", home)).toBe(join(home, ".local", "share", "example-server"));
    expect(defaultDataDir({ XDG_DATA_HOME: "" }, "linux", home)).toBe(join(home, ".local", "share", "example-server"));
  });

  it("uses %LOCALAPPDATA% on Windows and ~/.local/share elsewhere", () => {
    const local = join("C:", "Users", "ada", "AppData", "Local");
    expect(defaultDataDir({ LOCALAPPDATA: local }, "win32", home)).toBe(join(local, "example-server"));
    expect(defaultDataDir({ LOCALAPPDATA: local }, "darwin", home)).toBe(join(home, ".local", "share", "example-server"));
    expect(defaultDataDir({}, "win32", home)).toBe(join(home, ".local", "share", "example-server"));
  });
});

describe("the notes file", () => {
  let dir: string;
  let cleanup: () => void;
  const now = new Date("2026-03-10T12:00:00Z");

  beforeEach(() => {
    ({ dir, remove: cleanup } = scratch());
  });
  afterEach(() => {
    cleanup();
  });

  it("creates its directory on the first write, not before", async () => {
    const store = new NoteStore(join(dir, "not", "yet"));
    expect(await store.list()).toEqual([]);
    expect(readdirSync(dir)).toEqual([]);
    await store.add("first", [], now);
    expect(readdirSync(store.dir)).toEqual(["notes.json"]);
  });

  it("keeps every note when many writes land at once, and leaves no lock or temp file", async () => {
    // Two stores, as two processes would have, interleaving on one file.
    const one = new NoteStore(dir);
    const other = new NoteStore(dir);
    await Promise.all(Array.from({ length: 40 }, (_, i) => (i % 2 === 0 ? one : other).add(`note ${i}`, [], now)));
    const notes = await new NoteStore(dir).list();
    expect(notes.map((note) => note.id)).toEqual(Array.from({ length: 40 }, (_, i) => i + 1));
    expect(readdirSync(dir)).toEqual(["notes.json"]);
  });

  it("takes over a lock left behind by a process that died", async () => {
    const { utimesSync, writeFileSync } = await import("node:fs");
    const store = new NoteStore(dir);
    const lock = `${store.file}.lock`;
    writeFileSync(lock, "");
    const longAgo = new Date(Date.now() - 60_000);
    utimesSync(lock, longAgo, longAgo);
    await expect(store.add("after the crash", [], now)).resolves.toMatchObject({ id: 1 });
  });

  it("gives up on a live lock with a sentence, after waiting longer than a dead one lasts", async () => {
    const { writeFileSync, utimesSync } = await import("node:fs");
    const store = new NoteStore(dir);
    const lock = `${store.file}.lock`;
    writeFileSync(lock, "");
    // Keep the lock looking fresh, as a process that is still working would.
    const fresh = setInterval(() => { utimesSync(lock, new Date(), new Date()); }, 500);
    try {
      await expect(store.add("blocked", [], now)).rejects.toThrow(/is busy/);
    } finally {
      clearInterval(fresh);
    }
  });
});
