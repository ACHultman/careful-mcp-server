import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { serveStdio, type StdioServerHandle } from "@modelcontextprotocol/server/stdio";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { NOTES_URI, SERVER_VERSION, createServer } from "../src/server.js";
import { MAX_NOTES, NoteStore } from "../src/store.js";
import { ERAS, call, scratch, textOf } from "./helpers.js";

/**
 * The server and an SDK client in one process, joined by an in-memory pipe.
 * It goes through serveStdio, the same entry the real binary uses, so the
 * era decision is under test too. Each test gets an empty notes directory.
 */
describe.each(ERAS)("the server over $era", ({ mode, negotiated }) => {
  let client: Client;
  let handle: StdioServerHandle;
  let store: NoteStore;
  let cleanup: () => void;
  const clock = new Date("2026-03-10T12:00:00Z");

  beforeEach(async () => {
    const { dir, remove } = scratch();
    cleanup = remove;
    store = new NoteStore(dir);
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    handle = serveStdio(() => createServer({ store, now: () => clock }), { transport: serverSide });
    client = new Client({ name: "test", version: "0" }, { versionNegotiation: { mode } });
    await client.connect(clientSide);
  });

  afterEach(async () => {
    await client.close();
    await handle.close();
    cleanup();
  });

  it("negotiates the era it was asked for and says who it is", () => {
    expect(client.getNegotiatedProtocolVersion()).toBe(negotiated);
    expect(client.getServerVersion()).toMatchObject({ name: "example-server", version: SERVER_VERSION });
    expect(client.getInstructions()).toMatch(/search_notes/);
    expect(client.getServerCapabilities()).toMatchObject({ tools: {}, resources: {}, prompts: {} });
  });

  it("lists three tools, each with a title, schemas and honest annotations", async () => {
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name)).toEqual(["search_notes", "add_note", "delete_note"]);
    for (const tool of tools) {
      expect(tool.title).toBeTruthy();
      expect(tool.description).toMatch(/Use (it |only )?(when|before)/);
      expect(tool.inputSchema).toMatchObject({ type: "object", additionalProperties: false });
      expect(tool.outputSchema?.type).toBe("object");
      expect(tool.annotations?.openWorldHint).toBe(false);
    }
    const hints = Object.fromEntries(tools.map((tool) => [tool.name, tool.annotations]));
    expect(hints.search_notes).toMatchObject({ readOnlyHint: true });
    expect(hints.add_note).toMatchObject({ readOnlyHint: false, destructiveHint: false, idempotentHint: false });
    expect(hints.delete_note).toMatchObject({ readOnlyHint: false, destructiveHint: true, idempotentHint: true });
  });

  it("declares in the schema the limits on what a call may send", async () => {
    const { tools } = await client.listTools();
    const props = (name: string) =>
      tools.find((tool) => tool.name === name)?.inputSchema.properties as Record<string, Record<string, unknown>>;
    expect(props("add_note").text).toMatchObject({ minLength: 1, maxLength: 2000 });
    expect(props("add_note").tags).toMatchObject({ maxItems: 8, items: { pattern: expect.any(String) as string } });
    expect(props("search_notes").query).toMatchObject({ maxLength: 200 });
    expect(props("search_notes").limit).toMatchObject({ minimum: 1, maximum: 100 });
    for (const tool of tools) {
      for (const [name, schema] of Object.entries(props(tool.name))) {
        expect(schema.description, `${tool.name}.${name} has no description`).toBeTruthy();
      }
    }
  });

  it("adds a note and returns it as text and as structured content", async () => {
    const added = await call(client, "add_note", { text: "  Dentist moved\nto Tuesday 3pm ", tags: ["health", "health"] });
    expect(added.isError).toBeUndefined();
    expect(textOf(added)).toBe("Saved #1 Dentist moved to Tuesday 3pm [health]");
    expect(added.structuredContent).toEqual({
      note: { id: 1, text: "Dentist moved to Tuesday 3pm", tags: ["health"], created_at: "2026-03-10T12:00:00.000Z" },
    });
  });

  it("searches by word and by tag, newest first, and reports the total past the limit", async () => {
    await call(client, "add_note", { text: "Renew the passport", tags: ["admin"] });
    await call(client, "add_note", { text: "Passport photos are in the desk drawer" });
    await call(client, "add_note", { text: "Call the plumber", tags: ["admin"] });

    const byWord = await call(client, "search_notes", { query: "PASSPORT the" });
    expect(byWord.structuredContent).toMatchObject({ total: 2, notes: [{ id: 2 }, { id: 1 }] });

    const byTag = await call(client, "search_notes", { tag: "admin", limit: 1 });
    expect(byTag.structuredContent).toMatchObject({ total: 2, notes: [{ id: 3 }] });
    expect(textOf(byTag)).toBe("2 notes, showing the newest 1.\n#3 Call the plumber [admin]");

    const none = await call(client, "search_notes", { query: "nothing like this" });
    expect(none.isError).toBeUndefined();
    expect(none.structuredContent).toEqual({ total: 0, notes: [] });
  });

  it("deletes a note once, and says so plainly the second time", async () => {
    await call(client, "add_note", { text: "Temporary" });
    const first = await call(client, "delete_note", { id: 1 });
    expect(first.structuredContent).toMatchObject({ deleted: { id: 1, text: "Temporary" } });

    const second = await call(client, "delete_note", { id: 1 });
    expect(second.isError).toBe(true);
    expect(textOf(second)).toBe("There is no note #1. Call search_notes to see the ids that exist.");
    expect(await store.list()).toEqual([]);
  });

  it("never reuses an id", async () => {
    await call(client, "add_note", { text: "one" });
    await call(client, "delete_note", { id: 1 });
    const next = await call(client, "add_note", { text: "two" });
    expect(next.structuredContent).toMatchObject({ note: { id: 2 } });
  });

  // Bad arguments are the model's to fix, so they come back as a result it
  // can read. Nothing in this block may throw.
  it.each([
    ["an empty note", "add_note", { text: "" }, /The note is empty/],
    ["a note of only spaces", "add_note", { text: "   " }, /The note is empty/],
    ["a note that is too long", "add_note", { text: "x".repeat(2001) }, /at most 2000 characters/],
    ["too many tags", "add_note", { text: "ok", tags: "abcdefghi".split("") }, /At most 8 tags/],
    ["a tag with a space in it", "add_note", { text: "ok", tags: ["two words"] }, /short lowercase word/],
    ["a misspelled parameter", "add_note", { text: "ok", tag: ["work"] }, /Unrecognized key: "tag"/],
    ["a limit of zero", "search_notes", { limit: 0 }, /limit: /],
    ["an id that is not a number", "delete_note", { id: "1" }, /id: /],
    ["a missing id", "delete_note", {}, /id: /],
  ])("answers %s with an isError result the model can act on", async (_label, tool, args, message) => {
    const result = await call(client, tool, args);
    expect(result.isError).toBe(true);
    expect(textOf(result)).toMatch(message);
    expect(await store.list()).toEqual([]);
  });

  it("refuses the note after the last one that fits", async () => {
    for (let i = 0; i < MAX_NOTES; i++) await store.add(`note ${i}`, [], clock);
    const result = await call(client, "add_note", { text: "one too many" });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toMatch(/already 1000 notes/);
  });

  it("reports an unreadable notes file as a tool error that names the file", async () => {
    await call(client, "add_note", { text: "fine" });
    const { writeFile } = await import("node:fs/promises");
    for (const broken of ["{ not json", '{"version":1,"nextId":1,"notes":[null]}', '{"version":1,"nextId":-5,"notes":[]}']) {
      await writeFile(store.file, broken);
      expect((await call(client, "search_notes")).isError, broken).toBe(true);
      await expect(client.readResource({ uri: NOTES_URI }), broken).rejects.toThrow(/Move it aside/);
    }
    for (const [tool, args] of [["search_notes", {}], ["add_note", { text: "x" }], ["delete_note", { id: 1 }]] as const) {
      const result = await call(client, tool, args);
      expect(result.isError).toBe(true);
      expect(textOf(result)).toContain(store.file);
    }
  });

  it("reports a notes directory it cannot write to as a tool error that names the directory", async () => {
    const { writeFile } = await import("node:fs/promises");
    const blocked = `${store.dir}/a-file-not-a-directory`;
    await writeFile(blocked, "");
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    const other = serveStdio(() => createServer({ store: new NoteStore(blocked) }), { transport: serverSide });
    const second = new Client({ name: "test", version: "0" }, { versionNegotiation: { mode } });
    await second.connect(clientSide);
    const result = await call(second, "add_note", { text: "nowhere to go" });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain(`Could not write to the notes directory ${blocked}`);
    await second.close();
    await other.close();
  });

  // These are the client's mistakes, not the model's, so they are protocol errors.
  it("answers an unknown tool, resource or prompt with a JSON-RPC error", async () => {
    await expect(client.callTool({ name: "no_such_tool", arguments: {} })).rejects.toMatchObject({ code: -32602 });
    await expect(client.readResource({ uri: "notes://nope" })).rejects.toMatchObject({ code: -32602 });
    await expect(client.getPrompt({ name: "no-such-prompt" })).rejects.toMatchObject({ code: -32602 });
  });

  it("serves the notes as a resource and offers one prompt", async () => {
    await call(client, "add_note", { text: "In the resource", tags: ["x"] });
    const { resources } = await client.listResources();
    expect(resources).toMatchObject([{ uri: NOTES_URI, mimeType: "application/json" }]);
    expect(resources[0]?.description).toBeTruthy();
    const read = await client.readResource({ uri: NOTES_URI });
    const body = JSON.parse((read.contents[0] as { text: string }).text) as { notes: unknown[] };
    expect(body.notes).toMatchObject([{ id: 1, text: "In the resource", tags: ["x"] }]);

    const { prompts } = await client.listPrompts();
    expect(prompts.map((prompt) => prompt.name)).toEqual(["tidy-notes"]);
    expect(prompts[0]?.description).toBeTruthy();
    const prompt = await client.getPrompt({ name: "tidy-notes" });
    expect(prompt.messages[0]).toMatchObject({ role: "user", content: { type: "text" } });
  });
});
