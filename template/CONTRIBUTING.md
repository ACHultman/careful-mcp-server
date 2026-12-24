# Contributing

## Running it

Node 22 or later.

```sh
npm install      # also builds dist/
npm run check    # lint, typecheck, tests, and a packed-tarball smoke test
npm run pedant   # audit the built server with mcp-pedant
```

CI runs `check` on Linux (Node 22, 24, 26), macOS and Windows, an [mcp-pedant](https://github.com/ACHultman/mcp-pedant) audit at `--fail-on low` with `--probe-writes`, and an install from git on npm 10, 11 and 12. A pull request needs all of it green.

`npm test` touches neither the network nor your real notes: every test gets its own temp directory. `npm run smoke` runs `npm install`, so it needs the registry.

## The tests, by level

- `test/server.test.ts`: the server and an SDK client in one process, in both protocol eras. Most tests belong here.
- `test/stdio.test.ts`: the compiled binary as a child process. Arguments, stdout, exit on end-of-file, several processes at once.
- `scripts/smoke-packed.mjs`: `npm pack`, install the tarball, run what was installed.
- `test/release.test.ts`: the version and the name agree everywhere they are written.

## Changing a tool

Tool names, parameters and output fields are the public interface. A change to any of them goes in `CHANGELOG.md` under "Changed". A limit belongs in the schema, not only in the handler. A failure the model can fix is an `isError` result with a sentence in it, not a thrown error.

## A useful bug report

The version (`example-server --version`), Node version, operating system, the MCP client, the tool call that went wrong with its arguments, and what came back.

## Releasing

1. Bump `version` in `package.json` (`npm version --no-git-tag-version <x.y.z>` also updates the lockfile) and in `server.json`, in all three places it appears there.
2. Move the "Unreleased" notes in `CHANGELOG.md` under the new version, with the date.
3. Update the pinned tag in the README. `test/release.test.ts` fails if any of these disagree. It also fails if Dependabot has moved the mcp-pedant pin in `ci.yml` and the `pedant` script in `package.json` has not followed.
4. Tag `vX.Y.Z` on `main` and publish a GitHub Release from the changelog entry.

Publishing the release runs `.github/workflows/release.yml`, which checks the tag against `package.json`, runs `npm run check`, builds the MCP Bundle and attaches it and its `server.json` to the release. Nothing is published to npm or to the MCP Registry.
