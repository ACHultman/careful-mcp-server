# Security

## Reporting a vulnerability

Use GitHub's private vulnerability reporting: [Report a vulnerability](https://github.com/example-owner/example-server/security/advisories/new). Please do not open a public issue for something exploitable.

Fixes land on `main` and in a new tagged release. Only the latest release is supported.

## What this server is

A local process that speaks MCP on stdin and stdout and reads and writes one JSON file. It opens no sockets, makes no network calls, runs no subprocesses, and has no telemetry. Its runtime dependencies are the MCP SDK and zod.

## What it defends against

- **Malformed input.** Tool arguments are validated against strict schemas with declared bounds before a handler runs. A parameter the schema does not know is refused.
- **Half-written files.** The notes file is written beside itself and renamed into place.
- **Concurrent writers.** Several clients can share one notes file. Writes take a lock file, and a lock left by a dead process is taken over after five seconds.

## What it does not defend against

- **Other users and programs on your machine.** The file is not encrypted. On Linux and macOS it is written with mode 0600, and a directory the server creates gets mode 0700. Anything running as you can still read or edit it.
- **The model.** Notes are free text that the server hands back to whatever model is connected. Text saved in one session is read by a model in a later one. If something untrusted can get a note saved, it can put words in front of your model.
- **The client.** Everything the tools return goes wherever your MCP client sends tool results.
- **The install path.** `npx github:example-owner/example-server` clones this repository, installs its dependencies and runs the TypeScript compiler on your machine. Pin a release tag so you get what you reviewed. A tag can be moved by whoever controls the repository.
