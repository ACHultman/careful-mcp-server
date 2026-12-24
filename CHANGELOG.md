# Changelog

Notable changes to careful-mcp-server. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/spec/v2.0.0.html). What counts as the interface is the command line and the files a generated project contains. A project you already generated never changes; the changelog says what a new one would get.

## [Unreleased]

## [0.1.1] - 2026-12-24

### Changed

- A generated project audits with mcp-pedant v0.3.0, in its CI and in `npm run pedant`. It was v0.2.0. The generated server did not change and still scores 100 at `--fail-on low --probe-writes`.
- `docs/why.md` links to the v0.3.0 rule pages.

## [0.1.0] - 2026-12-24

First release.

### Added

- The generator, `bin/create.mjs`: one file, no dependencies. `npx -y github:ACHultman/careful-mcp-server#v0.1.0 my-server` writes a project named after the directory. `--owner`, `--author` and `--description` override what it infers. `--here` converts a repository made with "Use this template".
- The generated project, on `@modelcontextprotocol/server` 2.6: three example tools (`search_notes`, `add_note`, `delete_note`), one resource, one prompt, both protocol eras, strict TypeScript, tests in memory, over stdio and from the packed tarball, CI with an OS and Node matrix, an mcp-pedant v0.2.0 audit at `--fail-on low --probe-writes`, an install from git on npm 10, 11 and 12, a release workflow that builds an MCP Bundle, and short CHANGELOG, SECURITY and CONTRIBUTING files.
- `docs/why.md`: the reason for each piece, with the mcp-pedant rule and the spec section.

[Unreleased]: https://github.com/ACHultman/careful-mcp-server/compare/v0.1.1...HEAD
[0.1.1]: https://github.com/ACHultman/careful-mcp-server/releases/tag/v0.1.1
[0.1.0]: https://github.com/ACHultman/careful-mcp-server/releases/tag/v0.1.0
