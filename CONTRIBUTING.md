# Contributing

## Running it

Node 22 or later. The generator has no dependencies, so there is nothing to install at the top level.

```sh
npm test             # the generator, without installing anything. Under a second.
npm run verify       # generate a project, npm ci, run its lint, typecheck, tests and smoke test
node scripts/verify.mjs --pedant --mcpb    # also audit it and build its bundle (network)
```

To work on the template itself, treat `template/` as the project it is:

```sh
cd template && npm install && npm run check
```

CI runs the generator's tests and `verify` on Linux (Node 22, 24, 26), macOS and Windows, audits a generated project with mcp-pedant at `--fail-on low --probe-writes`, runs the "Use this template" route, and installs the generator from git on npm 10, 11 and 12, then installs and checks what that wrote. A pull request needs all of it green.

## How the template works

`template/` is a real project named `example-server`, owned by `example-owner`, written by `Example Author`. The generator copies it and replaces those strings, plus `EXAMPLE_SERVER` (the environment variable prefix), `Example Server` (the title), the one-line description and the year in the licence. That is the whole mechanism. If you add a file to the template, use those names in it and it will be renamed with the rest. `npm test` fails if any of them survives in a generated project.

`template/gitignore` has no leading dot because npm leaves `.gitignore` files out of packages. The generator renames it.

## What a change to the template needs

- **A reason, in `docs/why.md`.** One paragraph: what it is, why, the mcp-pedant rule if there is one, the spec section if there is one. If the paragraph is hard to write, the change probably does not belong.
- **A test in the template** that fails without it. Run it once with the change reverted and say so in the pull request.
- **A score of 100.** `node scripts/verify.mjs --pedant` has to come back with no findings.
- **Fewer lines if possible.** The project is meant to be read end to end in ten minutes. A change that adds a dependency or a config file needs a strong reason.

## What I will merge

- Fixes for a client, platform or npm version where a generated project misbehaves. Say which.
- Updates when the SDK or the spec moves.
- Corrections to `docs/why.md`. If it is wrong about the spec, that is the worst kind of bug this repository can have.

## What I probably will not

- Other languages, other SDKs, or a choice of frameworks.
- Questions in the generator. It infers, or takes a flag.
- A templating engine.
- HTTP, authorization or deployment. See "What is not here" in `docs/why.md`.

## The README picture

The terminal picture at the top of the README is drawn from real output by `scripts/render-hero.mjs`. If you change what the generator prints, or move the mcp-pedant pin, run `npm run hero`, look at the four files in `.github/readme/`, and commit them. It generates a project, installs it and audits it, so it needs the network, and the audit includes a response time, so it is not checked in CI. The header of the script says what is cut and what styling is added.

## Releasing

Bump `version` in `package.json`, move the "Unreleased" notes in `CHANGELOG.md` under the new version, and update the pinned tag in the README and in the header of `bin/create.mjs`. `npm test` fails if the README pin disagrees with `package.json`. Then tag `vX.Y.Z` on `main` and publish a GitHub Release from the changelog entry.
