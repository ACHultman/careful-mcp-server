#!/usr/bin/env node
// The whole generator. It copies template/ and replaces a handful of strings.
// There is no templating language: template/ is a working project called
// "example-server" by "example-owner", and this renames it.
//
//   npx github:ACHultman/careful-mcp-server#v0.1.0 my-server
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const TEMPLATE = join(root, "template");
const SELF = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const DEFAULT_DESCRIPTION = "An MCP server that keeps short notes in a local file.";

const HELP = `${SELF.name} ${SELF.version}
Writes a new MCP server project: TypeScript, stdio, tests, CI.

Usage:
  careful-mcp-server <directory> [options]
  careful-mcp-server --here [options]

The project is named after the directory. It asks nothing.

Options:
  --owner <login>       GitHub user or organisation the repository will live
                        under. Worked out from git or gh if you leave it off.
  --author <name>       Name for the licence. Defaults to git's user.name.
  --description <text>  One sentence, at most 100 characters.
  --here                In a repository made with "Use this template": replace
                        its files with the project, named after the directory.
  --version, --help

${SELF.homepage}
`;

class UsageError extends Error {}

/** Never throws: a missing git or gh is just one fewer place to look. */
function ask(command, args, cwd) {
  try {
    return execFileSync(command, args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 10_000 }).trim();
  } catch {
    return "";
  }
}

export function checkName(name) {
  if (!/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/.test(name) || name.length > 60) {
    throw new UsageError(
      `"${name}" will not work as a project name. It becomes the npm name, the command and an environment variable prefix, so: lowercase letters, digits and single hyphens, starting with a letter. For example: my-server.`,
    );
  }
  return name;
}

/** my-mcp-server -> My MCP Server */
export const titleOf = (name) =>
  name.split("-").map((word) => (word === "mcp" ? "MCP" : word.charAt(0).toUpperCase() + word.slice(1))).join(" ");

/** my-server -> MY_SERVER */
export const envPrefixOf = (name) => name.toUpperCase().replaceAll("-", "_");

/** "owner" from any GitHub remote URL, or "". */
export const ownerFromRemote = (url) => /github\.com[:/]([A-Za-z0-9-]+)\/[^/\s]+$/.exec(url.trim())?.[1] ?? "";

/** "login" from a GitHub noreply address, or "". */
export const ownerFromEmail = (email) => /^(?:\d+\+)?([A-Za-z0-9-]+)@users\.noreply\.github\.com$/.exec(email.trim())?.[1] ?? "";

/**
 * With --here the repository's own remote says who owns it. Otherwise the
 * remote of whatever repository you happen to be standing in says nothing
 * about you, so only your own configuration is consulted.
 */
function inferOwner(cwd, here) {
  return (
    (here ? ownerFromRemote(ask("git", ["remote", "get-url", "origin"], cwd)) : "") ||
    ask("git", ["config", "--get", "github.user"], cwd) ||
    ask("gh", ["api", "user", "--jq", ".login"], cwd) ||
    ownerFromEmail(ask("git", ["config", "--get", "user.email"], cwd))
  );
}

/** These values land inside JSON, TypeScript strings and Markdown. Keep them plain. */
function checkText(what, value, max) {
  if (value.length === 0 || value.length > max || /["\\`$<>\p{Cc}]/u.test(value)) {
    throw new UsageError(`The ${what} has to be 1 to ${max} characters, on one line, without quotes, backslashes, backticks, $ or angle brackets.`);
  }
  return value;
}

function parse(argv) {
  const options = { here: false };
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--here") options.here = true;
    else if (arg === "--help" || arg === "-h") options.help = true;
    else if (arg === "--version" || arg === "-v") options.version = true;
    else if (arg === "--owner" || arg === "--author" || arg === "--description") {
      const value = argv[++i];
      if (value === undefined || value === "") throw new UsageError(`${arg} needs a value.`);
      options[arg.slice(2)] = value;
    } else if (arg.startsWith("-")) throw new UsageError(`Unknown option ${arg}.`);
    else positional.push(arg);
  }
  if (positional.length > 1) throw new UsageError("One directory at a time.");
  options.directory = positional[0];
  return options;
}

const SKIP = new Set(["node_modules", "dist", "build"]);

function* files(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* files(path);
    else yield path;
  }
}

/** Copy template/ to `target` and rename everything in it. */
export function generate(target, { name, owner, author, description = DEFAULT_DESCRIPTION, year = new Date().getFullYear() }) {
  cpSync(TEMPLATE, target, {
    recursive: true,
    filter: (source) => !SKIP.has(basename(source)) && !/\.(tgz|mcpb)$/.test(source),
  });
  // npm leaves .gitignore files out of a package, so the template carries it under another name.
  renameSync(join(target, "gitignore"), join(target, ".gitignore"));

  const replacements = new Map([
    ["example-server", name],
    ["EXAMPLE_SERVER", envPrefixOf(name)],
    ["example-owner", owner],
    ["Example Server", titleOf(name)],
    ["Example Author", author],
    [DEFAULT_DESCRIPTION, description],
    ["Copyright (c) 2026", `Copyright (c) ${year}`],
  ]);
  // One pass, so a new value that happens to contain an old one (a project
  // called example-owner-tools) is not rewritten a second time.
  const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp([...replacements.keys()].map(escape).join("|"), "g");
  for (const file of files(target)) {
    const before = readFileSync(file, "utf8");
    const after = before.replace(pattern, (found) => replacements.get(found));
    if (after !== before) writeFileSync(file, after);
  }
}

function main(argv) {
  const options = parse(argv);
  if (options.version) return void console.log(SELF.version);
  if (options.help) return void console.log(HELP);
  if (options.here ? options.directory !== undefined : options.directory === undefined) {
    throw new UsageError(options.here ? "--here takes no directory: it uses this one." : "Which directory? For example: careful-mcp-server my-server");
  }

  const target = resolve(options.here ? "." : options.directory);
  const name = checkName(basename(target));

  if (options.here) {
    const origin = ask("git", ["remote", "get-url", "origin"], target);
    if (!existsSync(join(target, "template", "package.json")) || !existsSync(join(target, "bin", "create.mjs"))) {
      throw new UsageError("--here is for a copy of the careful-mcp-server repository, made with \"Use this template\". This directory is not one.");
    }
    if (/ACHultman\/careful-mcp-server(\.git)?$/i.test(origin)) {
      throw new UsageError("This is careful-mcp-server itself, not a copy of it. --here would delete the generator.");
    }
    // Everything but .git is about to go. Only do that when git can give all of it back.
    if (!existsSync(join(target, ".git")) || ask("git", ["rev-parse", "--verify", "HEAD"], target) === "" || ask("git", ["status", "--porcelain"], target) !== "") {
      throw new UsageError("--here deletes every file here except .git, so it needs a git repository with at least one commit and nothing uncommitted or untracked. Commit or remove what git status shows, then run it again.");
    }
  } else if (existsSync(target) && (!statSync(target).isDirectory() || readdirSync(target).length > 0)) {
    throw new UsageError(`${target} already exists and is not empty. Nothing was written.`);
  }

  const owner = options.owner ?? inferOwner(options.here ? target : process.cwd(), options.here);
  if (!/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/.test(owner)) {
    throw new UsageError(
      owner === ""
        ? "Could not work out your GitHub login from git or gh. Say it with --owner <login>."
        : `"${owner}" is not a GitHub login.`,
    );
  }
  const author = checkText("author", options.author ?? (ask("git", ["config", "--get", "user.name"], process.cwd()) || owner), 100);
  const description = checkText("description", options.description ?? DEFAULT_DESCRIPTION, 100);
  const values = { name, owner, author, description };

  if (options.here) {
    // Build the project somewhere else first, then swap. Only .git survives.
    const staged = mkdtempSync(join(tmpdir(), "careful-mcp-server-"));
    try {
      generate(staged, values);
      for (const entry of readdirSync(target)) {
        if (entry !== ".git") rmSync(join(target, entry), { recursive: true, force: true });
      }
      cpSync(staged, target, { recursive: true });
    } finally {
      rmSync(staged, { recursive: true, force: true });
    }
  } else {
    generate(target, values);
    // A repository from the start, so the first commit is yours. Skipped inside an existing one.
    if (ask("git", ["rev-parse", "--is-inside-work-tree"], target) !== "true") ask("git", ["init", "-b", "main"], target);
  }

  const where = options.here ? "." : options.directory.replace(/[\\/]+$/, "");
  console.log(`
${name}, for github.com/${owner}/${name}, by ${author}.
${options.here ? "This repository is now the project." : `Written to ${where}/.`}

  ${options.here ? "" : `cd ${where} && `}npm install      # also builds
  npm run check       # lint, typecheck, tests, packed-tarball smoke test
  npm run pedant      # the review. It should have nothing to say.

Then make it yours:
  src/store.ts and the three tools in src/server.ts are the example. Replace them.
  README.md describes the example. Rewrite the first screen.
  The install commands pin #v0.1.0. They work once you tag v0.1.0 and publish a release.
  SECURITY.md links to private vulnerability reporting. Turn it on in the repository's settings.
${description === DEFAULT_DESCRIPTION ? "  The description is still the example's. It is in package.json, server.json, README.md and src/index.ts.\n" : ""}
Why each piece is there: ${SELF.homepage.replace("#readme", "")}/blob/main/docs/why.md`);
}

// npx runs this through a symlink in node_modules/.bin, so compare real paths.
if (process.argv[1] && fileURLToPath(import.meta.url) === realpathSync(process.argv[1])) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    if (!(error instanceof UsageError)) throw error;
    console.error(`careful-mcp-server: ${error.message}`);
    process.exitCode = 2;
  }
}
