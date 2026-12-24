import { readFileSync } from "node:fs";

import { McpServer, type CallToolResult } from "@modelcontextprotocol/server";
import * as z from "zod/v4";

import { StoreError, type Note, type NoteStore } from "./store.js";

export const SERVER_NAME = "example-server";
/** Read from package.json, one directory up from both src/ and dist/, so there is one place to bump. */
export const SERVER_VERSION = (
  JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { version: string }
).version;

export const NOTES_URI = "notes://all";

// Every limit a handler enforces is declared in the schema, where the model
// can read it before it trips over it.
const MAX_TEXT = 2000;
const MAX_QUERY = 200;
const MAX_TAGS = 8;
const TAG = /^[a-z0-9][a-z0-9_-]{0,31}$/;
const TAG_RULE = 'A tag is a short lowercase word: letters, digits, "-" or "_", at most 32 characters.';

// What the server says about itself before any tool is chosen: how the tools
// fit together. Tool descriptions cannot do that one tool at a time.
const INSTRUCTIONS = [
  "A small local notebook. Use add_note when the user asks for something to be remembered,",
  "and search_notes before answering a question the notes might cover.",
  "Ids come from search_notes. Only call delete_note when the user asks for a note to go.",
  "Everything is one file on this machine; nothing is sent anywhere.",
].join(" ");

// ---- wire shapes -----------------------------------------------------------

const tag = z.string().regex(TAG, TAG_RULE);

const noteShape = z.object({
  id: z.number().int().describe("Stable id. Pass it to delete_note."),
  text: z.string(),
  tags: z.array(z.string()),
  created_at: z.string().describe("ISO 8601 UTC."),
});
type WireNote = z.infer<typeof noteShape>;

const toWire = (note: Note): WireNote => ({
  id: note.id,
  text: note.text,
  tags: note.tags,
  created_at: note.createdAt,
});

const line = (note: WireNote): string =>
  `#${note.id} ${note.text}${note.tags.length > 0 ? ` [${note.tags.join(", ")}]` : ""}`;

// ---- results ---------------------------------------------------------------

/**
 * A result says the same thing twice: `structuredContent` for a client that
 * wants data, checked against the tool's output schema, and text for a client
 * or a model that reads prose.
 */
function ok<T extends Record<string, unknown>>(text: string, structuredContent: T) {
  return { content: [{ type: "text" as const, text }], structuredContent };
}

/**
 * A tool execution error. The model reads the text, fixes its arguments and
 * tries again, so the text has to say what was wrong and what would be right.
 * A thrown error would reach the model as whatever the exception said.
 */
function fail(text: string): CallToolResult & { isError: true } {
  return { content: [{ type: "text", text }], isError: true };
}

/** Failures the store expects become tool errors. Anything else is a bug, and is reported as one. */
function failure(error: unknown): CallToolResult & { isError: true } {
  if (error instanceof StoreError) return fail(error.message);
  console.error(`${SERVER_NAME}: unexpected error:`, error);
  return fail("Something went wrong inside the server. The details are in its log (stderr), not here.");
}

// ---- server ----------------------------------------------------------------

export interface ServerOptions {
  store: NoteStore;
  /** Injectable clock, so tests do not depend on today's date. */
  now?: () => Date;
}

/**
 * Builds one server instance. The stdio entry calls this once per
 * connection, so anything shared across connections (the store) is passed in.
 */
export function createServer({ store, now = () => new Date() }: ServerOptions): McpServer {
  const server = new McpServer(
    { name: SERVER_NAME, title: "Example Server", version: SERVER_VERSION },
    { instructions: INSTRUCTIONS },
  );

  // A read-only tool. Hosts may call it without asking the user.
  server.registerTool(
    "search_notes",
    {
      title: "Search notes",
      description: [
        "Find saved notes by words in their text, by tag, or both. With no arguments it returns the newest notes.",
        "Use it before answering a question the notes might cover, and to find an id before delete_note.",
        "Do not use it to check that add_note worked: add_note already returns the saved note.",
      ].join(" "),
      inputSchema: z.strictObject({
        query: z
          .string()
          .max(MAX_QUERY)
          .optional()
          .describe('Words to look for, case-insensitive. Every word has to appear, e.g. "dentist tuesday".'),
        tag: tag.optional().describe('Only notes carrying this tag, e.g. "work".'),
        limit: z.number().int().min(1).max(100).optional().describe("Most notes to return. Defaults to 20."),
      }),
      outputSchema: z.object({
        total: z.number().int().describe("Matches before the limit was applied."),
        notes: z.array(noteShape).describe("Newest first."),
      }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ query, tag: wanted, limit = 20 }) => {
      try {
        const words = (query ?? "").toLowerCase().split(/\s+/).filter(Boolean);
        const matches = (await store.list())
          .filter((note) => wanted === undefined || note.tags.includes(wanted))
          .filter((note) => words.every((word) => note.text.toLowerCase().includes(word)))
          .reverse();
        const notes = matches.slice(0, limit).map(toWire);
        const summary =
          matches.length === 0
            ? "No notes match."
            : `${matches.length} ${matches.length === 1 ? "note" : "notes"}${notes.length < matches.length ? `, showing the newest ${notes.length}` : ""}.`;
        return ok([summary, ...notes.map(line)].join("\n"), { total: matches.length, notes });
      } catch (error) {
        return failure(error);
      }
    },
  );

  // A tool that writes but only ever adds. `destructiveHint` defaults to
  // true, so saying false here is what stops a host presenting it as a delete.
  server.registerTool(
    "add_note",
    {
      title: "Add a note",
      description: [
        "Save a short note to the local notes file and return it with its id.",
        "Use when the user asks for something to be remembered or written down.",
        "Do not use it for secrets such as passwords or tokens: the file is plain text.",
        "Notes cannot be edited. To change one, delete it and add the corrected text.",
      ].join(" "),
      inputSchema: z.strictObject({
        text: z
          .string()
          .min(1, "The note is empty. Say what should be remembered.")
          .max(MAX_TEXT, `A note is at most ${MAX_TEXT} characters. Split it, or keep the long version somewhere else.`)
          .describe('The note, in the user\'s words. "Dentist moved to Tuesday 3pm", not "appointment update".'),
        tags: z
          .array(tag)
          .max(MAX_TAGS, `At most ${MAX_TAGS} tags on one note.`)
          .optional()
          .describe(`Optional labels for finding the note later, e.g. ["work"]. ${TAG_RULE} Reuse existing tags.`),
      }),
      outputSchema: z.object({ note: noteShape }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async ({ text, tags }) => {
      try {
        // One note is one line, so a listing stays a listing.
        const tidy = text.trim().replace(/\s+/g, " ");
        // The schema lets whitespace through; the notebook does not.
        if (tidy.length === 0) return fail("The note is empty. Say what should be remembered.");
        const note = toWire(await store.add(tidy, [...new Set(tags)], now()));
        return ok(`Saved ${line(note)}`, { note });
      } catch (error) {
        return failure(error);
      }
    },
  );

  // A tool that destroys something. Saying so is what lets a host ask first.
  server.registerTool(
    "delete_note",
    {
      title: "Delete a note",
      description: [
        "Delete one note by id. The note is gone for good; there is no undo.",
        "Use only when the user asks for a note to be removed or replaced.",
        "Get the id from search_notes first. Do not guess one.",
      ].join(" "),
      inputSchema: z.strictObject({
        id: z.number().int().positive().describe("The note's id: the number after # in search_notes."),
      }),
      outputSchema: z.object({ deleted: noteShape }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    async ({ id }) => {
      try {
        const removed = await store.remove(id);
        // Not finding the note is the model's problem to fix, so it is a
        // result the model can read, not a protocol error it never sees.
        if (!removed) return fail(`There is no note #${id}. Call search_notes to see the ids that exist.`);
        const deleted = toWire(removed);
        return ok(`Deleted ${line(deleted)}`, { deleted });
      } catch (error) {
        return failure(error);
      }
    },
  );

  // A resource is data the user or host attaches, not something the model calls.
  server.registerResource(
    "notes",
    NOTES_URI,
    {
      title: "All notes",
      description: "Every note as JSON, oldest first. The same fields search_notes returns.",
      mimeType: "application/json",
    },
    async (uri) => {
      const notes = (await store.list()).map(toWire);
      return { contents: [{ uri: uri.href, mimeType: "application/json", text: JSON.stringify({ notes }, null, 2) }] };
    },
  );

  // A prompt is a message the user picks from a menu. It takes no arguments,
  // so a host can offer it as is.
  server.registerPrompt(
    "tidy-notes",
    {
      title: "Tidy my notes",
      description: "Go through the notes, point out duplicates and stale ones, and delete only what I agree to.",
    },
    () => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: [
              "Go through my notes with search_notes.",
              "Tell me which ones say the same thing twice, and which look out of date.",
              "Propose what to delete or merge, and wait for me to agree before calling delete_note.",
            ].join(" "),
          },
        },
      ],
    }),
  );

  return server;
}
