# careful-mcp-server

[![CI](https://github.com/ACHultman/careful-mcp-server/actions/workflows/ci.yml/badge.svg)](https://github.com/ACHultman/careful-mcp-server/actions/workflows/ci.yml)

A starter for an MCP server in TypeScript. Start here and you pass review.

<picture>
  <source media="(prefers-color-scheme: dark) and (max-width: 640px)" srcset=".github/readme/hero-dark-narrow.svg">
  <source media="(prefers-color-scheme: dark)" srcset=".github/readme/hero-dark.svg">
  <source media="(max-width: 640px)" srcset=".github/readme/hero-light-narrow.svg">
  <img src=".github/readme/hero-light.svg" width="836" alt="Terminal output of two commands. First the generator: my-server, for github.com/ACHultman/my-server, by Adam Hultman, written to my-server, followed by the three commands to run next: npm install, npm run check and npm run pedant. Then npm run pedant in the new project: mcp-pedant 0.3.0 audits my-server 0.1.0 over stdio in both protocol eras and reports Grade A, 100 out of 100, with no findings at any severity. It lists what the audit did and closes: Nothing to fix. I looked twice, which for a deterministic tool was a waste of both our time.">
</picture>

```sh
npx -y github:ACHultman/careful-mcp-server#v0.1.1 my-server
```

That writes `my-server/`: a working stdio server with three example tools, a resource and a prompt, tests at three levels, CI for three operating systems, and a release workflow. It asks no questions. The project scores 100 on [mcp-pedant](https://github.com/ACHultman/mcp-pedant), and its own CI holds it there.

The generator is one file with no dependencies. The project it writes does not depend on it. There is no framework and nothing to eject from: about 500 lines of source in three files, which you can read end to end in ten minutes, and [a document that says why each piece is there](docs/why.md).

Node 22 or later. npm 12 needs `--allow-git=root` after `-y`. It is TypeScript, stdio first, and opinionated. [Scope](#scope) says what that leaves out.

## What it does

```
$ npx -y github:ACHultman/careful-mcp-server#v0.1.1 my-server

my-server, for github.com/ACHultman/my-server, by Adam Hultman.
Written to my-server/.

  cd my-server && npm install      # also builds
  npm run check       # lint, typecheck, tests, packed-tarball smoke test
  npm run pedant      # the review. It should have nothing to say.

...
```

It goes on to list what to change to make the project yours.

The name comes from the directory. The GitHub owner comes from `git config github.user`, then `gh`, then a GitHub noreply address in `user.email`. The author comes from `git config user.name`. Each has a flag if the guess is wrong: `--owner`, `--author`, and `--description` for the one-line description. If it cannot work out the owner it stops and says so; it does not write a project full of placeholder URLs.

Then the review:

```
$ npm run pedant

mcp-pedant 0.3.0  node dist/index.js

my-server 0.1.0  stdio, 2026-07-28 + 2025-11-25
Grade A  100/100  0 high, 0 medium, 0 low, 0 info

What I did
  Connected over stdio speaking 2026-07-28 and 2025-11-25, first reply after 133 ms.
  Read 3 tools, 1 prompt and 1 resource.
  Called with no arguments, because they are declared read-only: search_notes.
  Sent arguments their own schema rejects: search_notes, add_note, delete_note.
  Read this resource: notes://all.
  Fetched this prompt with no arguments: tidy-notes.

Nothing to fix. I looked twice, which for a deterministic tool was a waste of both our time.
```

And a session, driven by the SDK client over stdio. It is the same in both protocol eras:

```
== my-server 0.1.0, protocol 2026-07-28
tools: search_notes (read-only), add_note, delete_note (destructive)
> add_note {"text":"Dentist moved to Tuesday 3pm","tags":["health"]}
Saved #1 Dentist moved to Tuesday 3pm [health]
> add_note {"text":"x","tag":["health"]}
[isError] Input validation error: Invalid arguments for tool add_note: Unrecognized key: "tag"
> add_note {"text":""}
[isError] Input validation error: Invalid arguments for tool add_note: text: The note is empty. Say what should be remembered.
> search_notes {"query":"dentist"}
1 note.
#1 Dentist moved to Tuesday 3pm [health]
> delete_note {"id":1}
Deleted #1 Dentist moved to Tuesday 3pm [health]
> delete_note {"id":1}
[isError] There is no note #1. Call search_notes to see the ids that exist.
> no_such_tool {}
[JSON-RPC error -32602] Tool no_such_tool not found
```

The example is a notes file. You will delete it. What you keep is the shape around it.

## What you get

```
my-server/
  src/index.ts        the command: --version, --help, and serveStdio for both protocol eras
  src/server.ts       three tools, a resource, a prompt. Schemas, annotations, results, errors
  src/store.ts        the example's local state: where files go on each OS, atomic and locked writes
  test/server.test.ts     the server and an SDK client in one process, once per era
  test/stdio.test.ts      the compiled binary as a child process: arguments, stdout, exit on EOF
  test/store.test.ts      data directory rules, concurrent writers, stale locks
  test/release.test.ts    one version and one name, everywhere they are written
  scripts/smoke-packed.mjs    npm pack, install the tarball, run what was installed
  scripts/build-mcpb.mjs      the MCP Bundle and the registry's server.json for it
  .github/workflows/ci.yml        OS and Node matrix, mcp-pedant audit, install from git on npm 10, 11, 12
  .github/workflows/release.yml   checks the tag, builds the bundle, attaches it to the release
  .github/dependabot.yml          moves the pins
  README.md  CHANGELOG.md  SECURITY.md  CONTRIBUTING.md  LICENSE  server.json
```

The practices, each with its reason in [docs/why.md](docs/why.md):

- Both protocol eras from one factory, and tests that ask for each by name.
- Zod input and output schemas. Inputs are strict, every parameter is described, every limit is declared.
- Annotations on every tool: one read-only, one that only adds, one that destroys.
- `structuredContent` and readable text in every result.
- A mistake the model can fix is an `isError` result with a sentence in it. An unknown tool is a protocol error. An unexpected exception goes to stderr, not to the model.
- stdout is the protocol. The process exits when stdin closes.
- One rule for the data directory on Linux, macOS and Windows. Writes that survive a crash and a second process.
- An install section that is already correct: pinned to a tag, never a 40-character SHA, with the npm 12 flag.

## Use it as a GitHub template instead

The repository is also a template. Press "Use this template", clone your copy, and run:

```sh
node bin/create.mjs --here
```

That replaces the repository's files with the project, named after the directory, owned by whoever the `origin` remote says. Only `.git` survives, so it insists on a git repository with nothing uncommitted: whatever it deletes can be had back with `git checkout`. Commit the result. It refuses to run in this repository itself, going by the `origin` remote.

## Scope

- **TypeScript on Node 22 or later**, on `@modelcontextprotocol/server` 2.x. No other language, no other SDK.
- **stdio only.** There is no HTTP entry point. A local HTTP server has to validate `Origin` and `Host`, a remote one needs authorization and somewhere to run, and a starter cannot make those decisions for you. `createServer` does not know about its transport, so adding one later touches no tool.
- **Installs from GitHub, not npm.** The README, the CI and the release workflow all assume `npx github:owner/name#tag`. If you publish to npm, those are the parts to change.
- **No authorization, sampling, elicitation, subscriptions or pagination.** Not used, so not claimed.
- **No formatter and no framework.** It is opinionated about what a server does, not about where your semicolons go.
- **The example is small.** A notes file is not a database. `docs/why.md` says where it stops.
- The score is mcp-pedant's, at the version the generated CI pins. A new rule in a later release can cost points until the template catches up. Dependabot will propose the bump, and the audit will say what changed.

## Where it came from

I wrote four MCP servers and a reviewer for them: [mcp-pedant](https://github.com/ACHultman/mcp-pedant), [receipts-mcp](https://github.com/ACHultman/receipts-mcp), [Blame](https://github.com/ACHultman/Blame), [make-the-ferry](https://github.com/ACHultman/make-the-ferry) and [too-loud](https://github.com/ACHultman/too-loud). This is what the four servers had in common at 0.1.0, with the places they disagreed settled one way:

| Question | The servers at 0.1.0 | Here |
| --- | --- | --- |
| A parameter the schema does not know | Three drop it silently (`z.object`). One refuses it (`z.strictObject`). | Refused. A dropped `tag` where `tags` was meant is a success with the wrong result. |
| An unknown command-line argument | Two start the server anyway. Two exit with code 2. | Exit 2. A typo should not look like a hang. |
| Where the version lives | Three read `package.json` at run time. One keeps a constant and a test. | `package.json`, plus the test. |
| Where data goes | XDG and `%LOCALAPPDATA%` in two, `~/.name` in one. One accepts a relative `XDG_CACHE_HOME`. | XDG, `%LOCALAPPDATA%`, `~/` expanded, relative paths refused. |
| An unexpected exception | All four hand its message to the model. | Logged to stderr. The model is told the server has a fault. |
| Which era the tests speak | One asks for both. Three use the SDK client's default, which is the 2025 handshake. | Both, by name, in memory and over stdio. |
| Testing the packed tarball | One does. | Every push, on three operating systems. |
| The MCP Bundle | One writes a zip by hand. The reviewer uses Anthropic's `mcpb` CLI. | The CLI, pinned. |
| Releases | By hand in all four. | A workflow that checks the tag and attaches the bundle. |

Before building it I looked at what exists. The official [create-typescript-server](https://github.com/modelcontextprotocol/create-typescript-server) was archived in 2024 and predates the current SDK. The SDK's [examples](https://github.com/modelcontextprotocol/typescript-sdk/tree/main/examples) show one feature each, which is their job, and none is a project with tests and CI. There are many template repositories and `create-*` packages on npm. I searched them and did not read them all; I found none that puts an audit in the generated CI. [create-mcp-server](https://github.com/shriramkv/create-mcp-server) has the same idea as this, in Python: build the server that passes, instead of grading it afterwards.

## Development

```sh
npm test             # the generator: what it writes and what it refuses. No install.
npm run verify       # generate a project, npm ci, and run its checks
node scripts/verify.mjs --pedant --mcpb    # and audit it, and build its bundle (network)
```

`template/` is the project, as a working project called `example-server`. You can `cd template && npm install && npm run check`. The generator copies it and replaces a handful of strings; there is no templating language to learn. CI generates a project on every push and runs that project's own checks on Linux, macOS and Windows, audits it with mcp-pedant, and installs the generator from git on npm 10, 11 and 12.

[CONTRIBUTING.md](CONTRIBUTING.md) says what a change to the template needs, [SECURITY.md](SECURITY.md) says how to report a vulnerability, and [CHANGELOG.md](CHANGELOG.md) says what changed.

## Related

- [mcp-pedant](https://github.com/ACHultman/mcp-pedant): the reviewer. It audits an MCP server and cites the spec for each finding.
- [mcp-stickler](https://github.com/ACHultman/mcp-stickler): the proxy. It sits between a client and a stdio server and enforces a policy.
- [careful-mcp-server](https://github.com/ACHultman/careful-mcp-server): the starter. It writes a TypeScript MCP server that passes the review.
- [claude-plugins](https://github.com/ACHultman/claude-plugins): the marketplace. It installs my MCP servers as Claude Code plugins.

## Licence

MIT. Adam Hultman. The generated project is yours, under MIT with your name on it, and you can change that.
