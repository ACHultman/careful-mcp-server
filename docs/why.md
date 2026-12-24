# Why each piece is here

The generated project is small on purpose, and nothing in it is decoration. This is the reason for each piece, the [mcp-pedant](https://github.com/ACHultman/mcp-pedant) rule that checks it where there is one, and the part of the specification it comes from. The spec links point at revision 2026-07-28.

Read it next to the code. Each section names the file it is about. For the same ground as a checklist, see [What a careful MCP server looks like](https://github.com/ACHultman/mcp-pedant/blob/v0.2.0/docs/careful-server.md).

Three labels, borrowed from mcp-pedant, say how much weight a section carries. **MUST** and **SHOULD** are the spec's words. **Mine** is an opinion: the argument is in the paragraph, and you may disagree with it.

## The process

### Serve both protocol eras from one factory

`src/index.ts`. **SHOULD, in effect.** Revision 2026-07-28 removed the `initialize` handshake: a modern client opens with `server/discover` and sends its version on every request. Plenty of hosts still open with `initialize`. A server that speaks only one of the two is invisible to the other half, and a handshake-era client cannot even be told why. `serveStdio` reads the opening message, decides the era, and calls `createServer` for whichever it is. That is why `createServer` is a factory and not a module-level object, and why the store is created outside it: one process, possibly several server instances, one notes file.
Rules: [`era/legacy-only`][r-era-legacy], [`era/modern-only`][r-era-modern], [`era/surface-drift`][r-era-drift]. Spec: [versioning][s-versioning].

### stdout is the protocol

`src/index.ts`. **MUST.** On stdio every line on stdout has to be a JSON-RPC message. One `console.log` is a parse error in a strict client and an unexplained hang in a lenient one. So the startup line goes to `console.error`, the `onerror` callback writes to stderr, and `--version` and `--help` are the only code paths that write to stdout by hand, because then there is no protocol. `test/stdio.test.ts` starts the real binary and parses every line it prints.
Rule: [`stdio/stdout-noise`][r-stdout]. Spec: [stdio][s-stdio].

### Exit when stdin closes

`src/index.ts`. **SHOULD.** Closing stdin is how a client says goodbye, and it is the only signal that works the same on Windows. The SDK's transport closes on end-of-file. Your part is to not keep the event loop alive afterwards: no interval, no open pool, no watcher that outlives the connection. The store here opens the file per call and holds nothing. The signal handlers are for a person pressing Ctrl-C. The test closes stdin and waits for exit code 0, with no kill and no timeout.
Rule: [`stdio/no-exit-on-eof`][r-eof]. Spec: [stdio, shutdown][s-shutdown].

### Answer the first request quickly

`src/index.ts`. **Mine.** A host starts every configured server before the user can type, and gives up on slow ones. Nothing here happens before the first reply except reading `package.json` for the version and a few environment variables. The notes directory is not even created until the first write. If your server needs a download or a warm cache, do it when a tool first needs it.
Rule: [`stdio/slow-start`][r-slow].

### `--version`, `--help`, and no to anything else

`src/index.ts`. **Mine.** No rule checks this. `--version` is the first line of every useful bug report and the cheapest possible install test: CI runs `npx <git spec> --version` on three npm versions. `--help` names the environment variable the server reads, and a test fails if it stops doing so. An unknown argument exits with code 2. The alternative is a typo that starts the server, which then waits on stdin for a client that is not there, and looks exactly like a hang. Neither path calls `process.exit()`, which can cut off output that is still on its way down a pipe.

### Say who you are, and how the tools fit together

`src/server.ts`. **SHOULD** for the name and version, **mine** for instructions. The name and version are what a host shows in its server list and what ends up in a bug report. The version is read from `package.json`, so there is one place to bump. `instructions` is the one string that can say what no single tool description can: what to call first, what needs an id from what, what not to do unprompted. Keep it to workflow. Do not repeat the tool descriptions in it.
Rules: [`discover/server-info-missing`][r-info], [`server/instructions-missing`][r-instr]. Spec: [discover][s-discover].

### Know what the SDK is doing for you

Nowhere in the project, which is the point. **MUST**, several times over. `McpServer` puts `resultType` on every result, puts `ttlMs` and `cacheScope` on list and read results, refuses an unknown protocol version with `-32022` and the list of versions it does speak, and answers an unknown method with `-32601`. You wrote none of that. If you ever drop below `McpServer` to hand-build a result, or put a proxy in front of the server, all of it becomes your job. The audit in CI is what notices.
Rules: [`protocol/result-type-missing`][r-resulttype], [`protocol/cache-hints-missing`][r-cache], [`protocol/unsupported-version-accepted`][r-version], [`protocol/unknown-method`][r-method], [`protocol/reserved-error-code`][r-reserved]. Spec: [result responses][s-results], [caching][s-caching], [version negotiation][s-negotiation].

## Tools as a model sees them

### Descriptions say when, not only what

`src/server.ts`. **Mine.** The model chooses a tool from its description and nothing else. "Search notes" is a label. "Use it before answering a question the notes might cover, and to find an id before delete_note. Do not use it to check that add_note worked" is a decision the model can make. Each description here has a sentence for when, a sentence for when not, and names the other tool where there is one. They are also short: every description is paid for in every conversation the server is attached to, called or not.
Rules: [`tool/description-missing`][r-desc-missing], [`tool/description-thin`][r-desc-thin], [`tool/description-no-usage-guidance`][r-desc-usage], [`tool/description-too-long`][r-desc-long]. Spec: [tools, user interaction model][s-tools-model].

### Every parameter is described, and unknown ones are refused

`src/server.ts`. **Mine** and **MUST.** `.describe()` on a Zod field becomes the `description` in the JSON Schema, and that is the only documentation the model gets for the argument. Say the format and give an example. The input schemas are `z.strictObject`, not `z.object`. With `z.object` a parameter the schema does not know is silently dropped, so a model that sends `tag` where the schema says `tags` gets a success and an untagged note. With a strict object the published schema carries `additionalProperties: false` and the call is refused with the parameter named. The SDK validates every call against the schema before your handler runs; that is the spec's "servers MUST validate all tool inputs", done for you as long as the schema is the truth.
Rules: [`tool/param-undescribed`][r-param], [`call/invalid-input-accepted`][r-invalid], [`tool/no-params-open-schema`][r-open], [`tool/input-schema-invalid`][r-schema]. Spec: [tools, security considerations][s-tools-sec].

### Limits live in the schema

`src/server.ts`. **Mine.** A note is at most 2000 characters, a query 200, a note has at most 8 tags, a search returns at most 100. Each of those is `maxLength`, `maxItems` or `maximum` in the schema, with the constant next to it. A limit that exists only inside the handler is one the model discovers by hitting it. A limit that exists nowhere is a model pasting a whole file into `query`. The custom messages on the Zod checks matter too: they are what the model reads when it gets it wrong. One test reads the limits back out of `tools/list`, so the schema and the handler cannot drift apart quietly.
Rule: [`tools/inputs-unbounded`][r-bounds]. Spec: [tools, security considerations][s-tools-sec].

### Annotations, because the default is "destructive"

`src/server.ts`. **Spec fact.** A tool with no annotations must be assumed to write, to destroy, and to reach the outside world. A careful host then confirms every call, and a careless one cannot tell your search from your delete. The three tools show the three cases. `search_notes` is `readOnlyHint: true`, so a host may run it without asking. `add_note` writes, and says `destructiveHint: false`, because `destructiveHint` defaults to true and an append-only tool that stays silent is presented as one that may destroy things. `delete_note` says `destructiveHint: true` and `idempotentHint: true`: it is the one a host should confirm, and repeating it does no further harm. All three say `openWorldHint: false`, because nothing leaves the machine. The hints are claims, not enforcement. Make them true.
Rules: [`tool/annotations-missing`][r-ann-missing], [`tool/destructive-by-default`][r-ann-default], [`tool/annotations-contradictory`][r-ann-contra], [`tool/read-only-suspect`][r-ann-suspect]. Spec: [ToolAnnotations][s-annotations].

The annotations are also what lets a reviewer be safe. mcp-pedant only calls a tool that declares `readOnlyHint: true`. With `--probe-writes` it sends the other tools arguments their own schemas reject, to see how they refuse. A server that validates refuses and nothing is written, which is why the generated CI can run the audit with `--probe-writes` against a throwaway directory and expect the directory to stay empty.

### Structured output and text, both

`src/server.ts`, the `ok` helper. **MUST** and **SHOULD.** Every tool declares an `outputSchema` and returns `structuredContent` that conforms to it. A program, or a model that prefers data, gets typed fields and knows the shape before it calls. Every result also carries a text block, because clients that predate structured output show the user only `content`. The text is a sentence and a short listing, not the JSON again: it is the half a person reads. The SDK checks each result against the output schema before it is sent, and turns a mismatch into an error, so a wrong shape fails a test instead of reaching a client.
Rules: [`tool/output-schema-missing`][r-out-missing], [`call/output-schema-violation`][r-out-violation], [`call/structured-without-text`][r-out-text], [`call/json-as-text`][r-json-text]. Spec: [output schema][s-output], [structured content][s-structured].

### A mistake the model can fix is a result, not an exception

`src/server.ts`, the `fail` and `failure` helpers. **Spec fact.** There are two kinds of failure and they travel differently. A tool execution error is a normal result with `isError: true` and text. The model reads it and tries again. A protocol error is a JSON-RPC error. It goes to the host, and the model usually never sees it. So "there is no note #7, call search_notes to see the ids that exist" is an `isError` result, and so is every schema failure, which the SDK turns into one for you. A tool that does not exist, a resource that does not exist and a prompt that does not exist are the client's mistakes, and the SDK answers them with `-32602`. The text of an error result is the only thing the model has to recover with, so it says what was wrong and what would be right.
Rules: [`call/validation-as-protocol-error`][r-val-proto], [`call/unknown-tool-not-protocol-error`][r-unknown-tool], [`call/error-without-message`][r-err-msg], [`call/no-reply`][r-no-reply], [`resource/unknown-uri-not-error`][r-res-unknown], [`prompt/unknown-name-not-error`][r-prompt-unknown]. Spec: [tools, error handling][s-tools-errors], [resources, error handling][s-res-errors].

### An unexpected exception tells the model nothing

`src/server.ts`, the `failure` helper. **Mine.** If a handler throws, the SDK returns the exception's message to the model as an error result. For a bug, that message is whatever the exception said, `EACCES: permission denied, open '/Users/you/...'` or `Cannot read properties of undefined`: useless to the model, and not something to put in a transcript. Each tool handler catches. Errors the store expects (`StoreError`) are already sentences and pass through. Anything else is logged to stderr in full and reported to the model as a fault in the server, so it stops retrying and says so.

### No credentials in arguments

`src/store.ts`, `defaultDataDir`. **Mine.** The example has no secrets, but it shows where configuration comes from: the environment, read once at startup. Tool arguments are written by the model. A token passed as an argument has been through the model's context, the transcript and the host's logs before the server sees it. If your server needs a key, read it the way the data directory is read here.
Rule: [`tool/secret-argument`][r-secret]. Spec: [security best practices][s-security].

### One resource, one prompt, and what they are for

`src/server.ts`. **MUST** for the error cases, **mine** for the rest. Tools are chosen by the model. A resource is data the user or host attaches. A prompt is a message the user picks from a menu. The example has one of each so the wiring is there to copy, and you should delete them if your server has no use for them: a declared capability has to be answered. What is listed has to work. The resource reads, the prompt takes no arguments and can be fetched as is, and both have descriptions, because a URI and a name rarely say whether something is worth opening.
Rules: [`protocol/list-failed`][r-list], [`resource/read-failed`][r-res-read], [`prompt/get-failed`][r-prompt-get], [`resource/description-missing`][r-res-desc], [`prompt/description-missing`][r-prompt-desc]. Spec: [resources][s-resources], [prompts][s-prompts].

## Local state

### One rule for where files go, on every OS

`src/store.ts`, `defaultDataDir`. **Mine.** `$<NAME>_DATA_DIR` if set, else `$XDG_DATA_HOME`, else `%LOCALAPPDATA%` on Windows, else `~/.local/share`. Three details earn their lines. A leading `~/` in the variable is expanded, because MCP client config files pass environment values through without a shell, and an unexpanded `~` creates a directory named `~`. A relative value is refused at startup, because a server's working directory is whatever the client happened to start it in. A relative `XDG_DATA_HOME` is ignored, which is what the XDG specification says to do. The function takes the environment, the platform and the home directory as arguments, so the Windows branches are tested on Linux and the other way round. Path joining is still the host's, which is why CI also runs on all three. The server prints the directory it chose to stderr at startup.

### Writes that cannot leave half a file, from more than one process

`src/store.ts`. **Mine.** Two clients on one machine means two copies of the server and one notes file. Writes go to a temp file and are renamed into place, so a crash leaves the old file or the new one. Read-modify-write cycles take a lock file created with the exclusive flag, and a lock older than five seconds is treated as left behind by a process that died. A writer waits eight before giving up, so it outlasts one. `test/stdio.test.ts` starts six servers and has them all write at once. Remove the lock and that test fails: notes go missing. If your state is bigger than a small file, use SQLite, which is in Node as `node:sqlite` and does this properly.

## Tests

### Three levels, because each sees something the others cannot

`test/`, `scripts/smoke-packed.mjs`. **Mine.** In memory (`test/server.test.ts`): the server and an SDK client in one process, joined by an in-memory transport passed to `serveStdio`. Fast, and where most tests belong. Over real stdio (`test/stdio.test.ts`): the compiled `dist/index.js` as a child process. Only this level sees the shebang, the arguments, stray output on stdout and whether the process exits. From the tarball (`npm run smoke`): `npm pack`, install the result in an empty directory, run the installed bin. Only this level notices a file missing from `"files"` in `package.json`, which is the bug that passes every other test and breaks every install. The test run compiles the project first, so no test skips itself because `dist/` is missing.

### Both eras, on purpose

`test/helpers.ts`. **Mine.** The SDK client defaults to the 2025 handshake. A test suite that constructs `new Client(...)` and nothing else never sends a single 2026-07-28 request, and passes. The in-memory and stdio suites run once per era with `versionNegotiation` set explicitly, and assert the version that was negotiated.
Rules: [`era/legacy-only`][r-era-legacy], [`era/surface-drift`][r-era-drift]. Spec: [versioning][s-versioning].

### Strict TypeScript and a type-aware linter

`tsconfig.json`, `eslint.config.js`. **Mine.** `strict`, `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes` are on, and ESLint runs typescript-eslint's strict type-checked rules. A tool handler is a function from untrusted JSON to a promise. The compiler and the linter catch an unawaited promise, an unchecked index and an `any` that leaked in from `JSON.parse` for free.

## Shipping

### CI runs what a user will run

`.github/workflows/ci.yml`. **Mine.** Three jobs. `check` runs lint, typecheck, tests and the tarball smoke test on Linux with Node 22, 24 and 26, and on macOS and Windows with Node 24: path handling, file locking and `.cmd` shims are where a server breaks on Windows. `pedant` audits the built server with mcp-pedant at `--fail-on low`, which means any finding that costs points fails the build, pinned to a release tag so a green run means the same thing next month. `install` runs `npx` against the commit under test with an empty cache on npm 10, 11 and 12, because that is the command in the README and each of those npm versions treats a git spec differently. Dependabot is configured to propose new pins for the actions, the reviewer included. It cannot see the same pin inside the `pedant` script in `package.json`, so a test fails until the two agree.

### Install from git: pin a tag, never a full SHA

`README.md`. **Measured.** The project is not on npm, so the install command is `npx -y github:owner/name#v0.1.0`. Without the `#v0.1.0` a user gets whatever `main` is that day. A full 40-character commit SHA looks like the careful choice and fails on npm 10, the npm that Node 22 ships, with "GitFetcher requires an Arborist constructor to pack a tarball". A tag works on npm 10, 11 and 12, and so does a 12-character SHA. npm 12 refuses git specs unless given `--allow-git=root`. The measurements are in [mcp-pedant's install notes](https://github.com/ACHultman/mcp-pedant#install-notes). `test/release.test.ts` fails if any install command in the README is unpinned or pins a different version. The `prepare` script builds on install, which is what makes a git install work at all, and `"files": ["dist"]` keeps the package to what runs.

### One version, written in five places, checked in one

`test/release.test.ts`. **Mine.** The version is in `package.json`, `package-lock.json`, `server.json`, the changelog and every install command in the README. The server reads its own from `package.json` at run time. The test fails if any of them disagree, so a release where the tag says one thing and `--version` says another cannot get past CI.

### `server.json`, the bundle, and the release workflow

`server.json`, `scripts/build-mcpb.mjs`, `.github/workflows/release.yml`. **Mine.** `server.json` is what the [MCP Registry](https://modelcontextprotocol.io/registry/about) reads. The registry has no package type for "install from a git repository", so the entry points at an MCP Bundle attached to the GitHub Release: a zip of the compiled server, its runtime dependencies and a manifest. Publishing a release runs the workflow, which refuses a tag that disagrees with `package.json`, runs the full check on the tagged commit, builds the bundle, and attaches it with a `server.json` that carries the bundle's SHA-256. The manifest's tool list is read from the running server, so it cannot drift. Nothing is published to npm or to the registry; that step stays a decision.

### CHANGELOG, SECURITY, CONTRIBUTING

**Mine.** Each is short and says something true about this project. The changelog treats tool names, parameters and output fields as the public interface, because for an MCP server they are. The security policy says what the server is, what it defends against and what it does not, including the two that are easy to leave out: text a tool returns is read by a model, and `npx` from git runs a build on the user's machine. The contributing notes say how the tests are laid out and how to cut a release.

## What is not here

- **HTTP.** The SDK's `createMcpHandler` serves Streamable HTTP from the same factory, and I left it out. A local HTTP server has to validate `Origin` and `Host` or any web page the user has open can drive it ([`http/origin-not-validated`][r-origin]). A remote one needs authorization and somewhere to run. Both are decisions a starter cannot make for you, and a second entry point would double what you have to read. `createServer` does not know about its transport, so adding one later touches no tool.
- **Authorization, sampling, elicitation, subscriptions, pagination, resource templates.** Not used, so not claimed.
- **A formatter.** Bring your own.
- **Publishing to npm.** Everything here installs from GitHub. If you publish, the install section of the README and the `install` job in CI are the parts that change.

[r-era-legacy]: https://github.com/ACHultman/mcp-pedant/blob/v0.2.0/docs/rules.md#eralegacy-only
[r-era-modern]: https://github.com/ACHultman/mcp-pedant/blob/v0.2.0/docs/rules.md#eramodern-only
[r-era-drift]: https://github.com/ACHultman/mcp-pedant/blob/v0.2.0/docs/rules.md#erasurface-drift
[r-stdout]: https://github.com/ACHultman/mcp-pedant/blob/v0.2.0/docs/rules.md#stdiostdout-noise
[r-eof]: https://github.com/ACHultman/mcp-pedant/blob/v0.2.0/docs/rules.md#stdiono-exit-on-eof
[r-slow]: https://github.com/ACHultman/mcp-pedant/blob/v0.2.0/docs/rules.md#stdioslow-start
[r-info]: https://github.com/ACHultman/mcp-pedant/blob/v0.2.0/docs/rules.md#discoverserver-info-missing
[r-instr]: https://github.com/ACHultman/mcp-pedant/blob/v0.2.0/docs/rules.md#serverinstructions-missing
[r-resulttype]: https://github.com/ACHultman/mcp-pedant/blob/v0.2.0/docs/rules.md#protocolresult-type-missing
[r-cache]: https://github.com/ACHultman/mcp-pedant/blob/v0.2.0/docs/rules.md#protocolcache-hints-missing
[r-version]: https://github.com/ACHultman/mcp-pedant/blob/v0.2.0/docs/rules.md#protocolunsupported-version-accepted
[r-method]: https://github.com/ACHultman/mcp-pedant/blob/v0.2.0/docs/rules.md#protocolunknown-method
[r-reserved]: https://github.com/ACHultman/mcp-pedant/blob/v0.2.0/docs/rules.md#protocolreserved-error-code
[r-desc-missing]: https://github.com/ACHultman/mcp-pedant/blob/v0.2.0/docs/rules.md#tooldescription-missing
[r-desc-thin]: https://github.com/ACHultman/mcp-pedant/blob/v0.2.0/docs/rules.md#tooldescription-thin
[r-desc-usage]: https://github.com/ACHultman/mcp-pedant/blob/v0.2.0/docs/rules.md#tooldescription-no-usage-guidance
[r-desc-long]: https://github.com/ACHultman/mcp-pedant/blob/v0.2.0/docs/rules.md#tooldescription-too-long
[r-param]: https://github.com/ACHultman/mcp-pedant/blob/v0.2.0/docs/rules.md#toolparam-undescribed
[r-invalid]: https://github.com/ACHultman/mcp-pedant/blob/v0.2.0/docs/rules.md#callinvalid-input-accepted
[r-open]: https://github.com/ACHultman/mcp-pedant/blob/v0.2.0/docs/rules.md#toolno-params-open-schema
[r-schema]: https://github.com/ACHultman/mcp-pedant/blob/v0.2.0/docs/rules.md#toolinput-schema-invalid
[r-bounds]: https://github.com/ACHultman/mcp-pedant/blob/v0.2.0/docs/rules.md#toolsinputs-unbounded
[r-ann-missing]: https://github.com/ACHultman/mcp-pedant/blob/v0.2.0/docs/rules.md#toolannotations-missing
[r-ann-default]: https://github.com/ACHultman/mcp-pedant/blob/v0.2.0/docs/rules.md#tooldestructive-by-default
[r-ann-contra]: https://github.com/ACHultman/mcp-pedant/blob/v0.2.0/docs/rules.md#toolannotations-contradictory
[r-ann-suspect]: https://github.com/ACHultman/mcp-pedant/blob/v0.2.0/docs/rules.md#toolread-only-suspect
[r-out-missing]: https://github.com/ACHultman/mcp-pedant/blob/v0.2.0/docs/rules.md#tooloutput-schema-missing
[r-out-violation]: https://github.com/ACHultman/mcp-pedant/blob/v0.2.0/docs/rules.md#calloutput-schema-violation
[r-out-text]: https://github.com/ACHultman/mcp-pedant/blob/v0.2.0/docs/rules.md#callstructured-without-text
[r-json-text]: https://github.com/ACHultman/mcp-pedant/blob/v0.2.0/docs/rules.md#calljson-as-text
[r-val-proto]: https://github.com/ACHultman/mcp-pedant/blob/v0.2.0/docs/rules.md#callvalidation-as-protocol-error
[r-unknown-tool]: https://github.com/ACHultman/mcp-pedant/blob/v0.2.0/docs/rules.md#callunknown-tool-not-protocol-error
[r-err-msg]: https://github.com/ACHultman/mcp-pedant/blob/v0.2.0/docs/rules.md#callerror-without-message
[r-no-reply]: https://github.com/ACHultman/mcp-pedant/blob/v0.2.0/docs/rules.md#callno-reply
[r-res-unknown]: https://github.com/ACHultman/mcp-pedant/blob/v0.2.0/docs/rules.md#resourceunknown-uri-not-error
[r-prompt-unknown]: https://github.com/ACHultman/mcp-pedant/blob/v0.2.0/docs/rules.md#promptunknown-name-not-error
[r-secret]: https://github.com/ACHultman/mcp-pedant/blob/v0.2.0/docs/rules.md#toolsecret-argument
[r-list]: https://github.com/ACHultman/mcp-pedant/blob/v0.2.0/docs/rules.md#protocollist-failed
[r-res-read]: https://github.com/ACHultman/mcp-pedant/blob/v0.2.0/docs/rules.md#resourceread-failed
[r-prompt-get]: https://github.com/ACHultman/mcp-pedant/blob/v0.2.0/docs/rules.md#promptget-failed
[r-res-desc]: https://github.com/ACHultman/mcp-pedant/blob/v0.2.0/docs/rules.md#resourcedescription-missing
[r-prompt-desc]: https://github.com/ACHultman/mcp-pedant/blob/v0.2.0/docs/rules.md#promptdescription-missing
[r-origin]: https://github.com/ACHultman/mcp-pedant/blob/v0.2.0/docs/rules.md#httporigin-not-validated

[s-versioning]: https://modelcontextprotocol.io/specification/2026-07-28/basic/versioning
[s-negotiation]: https://modelcontextprotocol.io/specification/2026-07-28/basic/versioning#protocol-version-negotiation
[s-stdio]: https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/stdio
[s-shutdown]: https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/stdio#shutdown
[s-discover]: https://modelcontextprotocol.io/specification/2026-07-28/server/discover#discoverresult
[s-results]: https://modelcontextprotocol.io/specification/2026-07-28/basic#result-responses
[s-caching]: https://modelcontextprotocol.io/specification/2026-07-28/server/utilities/caching#cacheable-results
[s-tools-model]: https://modelcontextprotocol.io/specification/2026-07-28/server/tools#user-interaction-model
[s-tools-sec]: https://modelcontextprotocol.io/specification/2026-07-28/server/tools#security-considerations
[s-annotations]: https://modelcontextprotocol.io/specification/2026-07-28/schema#toolannotations
[s-output]: https://modelcontextprotocol.io/specification/2026-07-28/server/tools#output-schema
[s-structured]: https://modelcontextprotocol.io/specification/2026-07-28/server/tools#structured-content
[s-tools-errors]: https://modelcontextprotocol.io/specification/2026-07-28/server/tools#error-handling
[s-res-errors]: https://modelcontextprotocol.io/specification/2026-07-28/server/resources#error-handling
[s-security]: https://modelcontextprotocol.io/docs/2026-07-28/tutorials/security/security_best_practices
[s-resources]: https://modelcontextprotocol.io/specification/2026-07-28/server/resources
[s-prompts]: https://modelcontextprotocol.io/specification/2026-07-28/server/prompts
