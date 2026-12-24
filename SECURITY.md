# Security

## Reporting a vulnerability

Use GitHub's private vulnerability reporting: [Report a vulnerability](https://github.com/ACHultman/careful-mcp-server/security/advisories/new). It goes to me and nobody else. Please do not open a public issue for something exploitable.

This is a one-person project. I will answer when I can. Fixes land on `main` and in a new tagged release. Only the latest release is supported.

A weakness in the template is worth reporting even if it is small: it is copied into every project generated after it.

## What the generator does

`bin/create.mjs` copies the `template/` directory to the directory you name and replaces a handful of fixed strings in the copies. It runs `git config`, `git remote` and `gh api user` to work out a name and a GitHub login, and `git init` in the new directory. It makes no network request of its own, installs nothing, and runs no code from the template. It refuses a directory that exists and is not empty.

`--here` deletes everything in the current directory except `.git`. It only runs in a git repository with no uncommitted or untracked files that contains this repository's `bin/create.mjs` and `template/`, and refuses when the `origin` remote is this repository. A clone of a fork of this repository passes those checks; what it deletes there is all in git.

The values it substitutes (name, owner, author, description) are restricted to printable characters that cannot break out of the JSON, TypeScript and Markdown they are written into.

## What it does not defend against

- **The install path.** `npx github:ACHultman/careful-mcp-server` clones this repository and runs it. Pin a release tag so you get what you reviewed. A tag can be moved by whoever controls the repository.
- **The generated project's dependencies.** A new project installs from the lockfile the template shipped with. That lockfile ages. Dependabot is configured in the generated project; the first thing it proposes may be overdue.
- **What you build on top.** The generated server passes an audit of its protocol behaviour. That says nothing about the tools you add. [mcp-pedant's own list](https://github.com/ACHultman/mcp-pedant#what-it-does-not-check) of what it does not check applies in full.
