# Changelog

Notable changes to example-server. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/spec/v2.0.0.html). Tool names, parameters and output fields are the public interface: a change to any of them is listed under "Changed". Until 1.0, a minor version may make one.

## [Unreleased]

## [0.1.0] - not released yet

### Added

- Three tools: `search_notes`, `add_note`, `delete_note`. One resource, `notes://all`. One prompt, `tidy-notes`.
- Both protocol eras: 2026-07-28 and the 2025 `initialize` handshake.
- `server.json` for the MCP Registry, and an MCP Bundle built by the release workflow. Not published to the registry.

[Unreleased]: https://github.com/example-owner/example-server/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/example-owner/example-server/releases/tag/v0.1.0
