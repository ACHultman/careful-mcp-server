// The generator, without installing anything: what it writes, what it
// refuses, and that nothing of the template's own name survives.
// scripts/verify.mjs is the slow half: it installs and runs what was written.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

import { checkName, envPrefixOf, ownerFromEmail, ownerFromRemote, titleOf } from "../bin/create.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const CLI = join(root, "bin", "create.mjs");
const work = mkdtempSync(join(tmpdir(), "careful-test-"));
after(() => rmSync(work, { recursive: true, force: true, maxRetries: 3 }));

const run = (args, cwd = work) => spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: "utf8" });
const WHO = ["--owner", "octo-cat", "--author", "Ada Lovelace"];

function* walk(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === ".git") continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(path);
    else yield path;
  }
}

test("names", () => {
  for (const good of ["a", "my-server", "notes2", "my-mcp-server"]) assert.equal(checkName(good), good);
  for (const bad of ["", "My-Server", "2fast", "a--b", "-a", "a-", "a_b", "@me/server", "a.b", "x".repeat(61)]) {
    assert.throws(() => checkName(bad), /will not work as a project name/, bad);
  }
  assert.equal(titleOf("my-mcp-server"), "My MCP Server");
  assert.equal(envPrefixOf("my-mcp-server"), "MY_MCP_SERVER");
});

test("who owns it, from what git already knows", () => {
  assert.equal(ownerFromRemote("https://github.com/octo-cat/thing.git\n"), "octo-cat");
  assert.equal(ownerFromRemote("git@github.com:octo-cat/thing.git"), "octo-cat");
  assert.equal(ownerFromRemote("https://gitlab.com/octo-cat/thing.git"), "");
  assert.equal(ownerFromEmail("12345+octo-cat@users.noreply.github.com"), "octo-cat");
  assert.equal(ownerFromEmail("octo-cat@users.noreply.github.com"), "octo-cat");
  assert.equal(ownerFromEmail("ada@example.com"), "");
});

test("writes a project named after the directory", () => {
  const result = run(["my-mcp-server", ...WHO, "--description", "Looks things up in the parish register."]);
  assert.equal(result.status, 0, result.stderr);
  const dir = join(work, "my-mcp-server");
  const read = (file) => readFileSync(join(dir, file), "utf8");

  const pkg = JSON.parse(read("package.json"));
  assert.equal(pkg.name, "my-mcp-server");
  assert.deepEqual(pkg.bin, { "my-mcp-server": "dist/index.js" });
  assert.equal(pkg.mcpName, "io.github.octo-cat/my-mcp-server");
  assert.equal(pkg.author, "Ada Lovelace");
  assert.equal(pkg.description, "Looks things up in the parish register.");
  assert.equal(pkg.repository.url, "git+https://github.com/octo-cat/my-mcp-server.git");
  assert.equal(JSON.parse(read("package-lock.json")).name, "my-mcp-server");

  const registry = JSON.parse(read("server.json"));
  assert.equal(registry.name, "io.github.octo-cat/my-mcp-server");
  assert.equal(registry.title, "My MCP Server");
  assert.equal(registry.description, pkg.description);

  assert.match(read("LICENSE"), new RegExp(`Copyright \\(c\\) ${new Date().getFullYear()} Ada Lovelace`));
  assert.match(read("src/store.ts"), /env\.MY_MCP_SERVER_DATA_DIR/);
  assert.match(read("README.md"), /npx -y github:octo-cat\/my-mcp-server#v0\.1\.0/);
  assert.match(read(".github/workflows/ci.yml"), /uses: ACHultman\/mcp-pedant@v\d+\.\d+\.\d+\n/, "the reviewer is pinned to a release tag");

  // npm drops .gitignore from packages, so the template stores it as "gitignore".
  assert.ok(existsSync(join(dir, ".gitignore")) && !existsSync(join(dir, "gitignore")));
  assert.ok(existsSync(join(dir, ".git")), "a repository from the start");
  for (const left of ["node_modules", "dist", "build"]) assert.ok(!existsSync(join(dir, left)), left);

  // Nothing of the template's own identity is left behind.
  for (const file of walk(dir)) {
    const text = readFileSync(file, "utf8");
    for (const token of ["example-server", "EXAMPLE_SERVER", "example-owner", "Example Server", "Example Author"]) {
      assert.ok(!text.includes(token), `${token} is still in ${file}`);
    }
  }
});

test("a name that contains one of the template's own names is not rewritten twice", () => {
  assert.equal(run(["example-owner-tools", ...WHO]).status, 0);
  const pkg = JSON.parse(readFileSync(join(work, "example-owner-tools", "package.json"), "utf8"));
  assert.equal(pkg.name, "example-owner-tools");
  assert.equal(pkg.mcpName, "io.github.octo-cat/example-owner-tools");
});

test("keeps the example's description when none is given, and says so", () => {
  const result = run(["plain", ...WHO]);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /The description is still the example's/);
  assert.equal(JSON.parse(readFileSync(join(work, "plain", "package.json"), "utf8")).description, "An MCP server that keeps short notes in a local file.");
});

test("refuses, with exit code 2 and nothing written", () => {
  mkdirSync(join(work, "taken"));
  writeFileSync(join(work, "taken", "keep.txt"), "mine");
  const cases = [
    [[], /Which directory/],
    [["Not_A_Name", ...WHO], /will not work as a project name/],
    [["taken", ...WHO], /already exists and is not empty/],
    [["a", "b", ...WHO], /One directory at a time/],
    [["x", "--owner", "not a login"], /is not a GitHub login/],
    [["x", ...WHO, "--description", 'has "quotes"'], /without quotes/],
    [["x", ...WHO, "--description", "y".repeat(101)], /1 to 100 characters/],
    [["x", ...WHO, "--frobnicate"], /Unknown option --frobnicate/],
    [["x", "--owner"], /--owner needs a value/],
    [["x", "--owner", ""], /--owner needs a value/],
    [["x", ...WHO, "--author", "Ada\tTab"], /on one line/],
    [["x", "--here", ...WHO], /--here takes no directory/],
  ];
  for (const [args, message] of cases) {
    const result = run(args);
    assert.equal(result.status, 2, args.join(" "));
    assert.match(result.stderr, message);
    assert.equal(result.stdout, "");
  }
  assert.ok(!existsSync(join(work, "x")));
  assert.deepEqual(readdirSync(join(work, "taken")), ["keep.txt"]);
});

test("--version and --help", () => {
  const { version } = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  assert.equal(run(["--version"]).stdout, `${version}\n`);
  assert.match(run(["--help"]).stdout, /--owner <login>/);
});

test("--here turns a copy of this repository into the project, and keeps .git", () => {
  const copy = join(work, "from-template");
  mkdirSync(copy);
  for (const entry of ["bin", "template", "package.json", "README.md", "docs"]) {
    cpSync(join(root, entry), join(copy, entry), {
      recursive: true,
      filter: (source) => !/[\\/]template[\\/](node_modules|dist|build)$/.test(source),
    });
  }
  const git = (...args) => execFileSync("git", args, { cwd: copy, encoding: "utf8" });
  git("init", "-q", "-b", "main");
  git("remote", "add", "origin", "https://github.com/octo-cat/from-template.git");
  const here = (...args) => spawnSync(process.execPath, [join(copy, "bin", "create.mjs"), "--here", ...args], { cwd: copy, encoding: "utf8" });

  // Uncommitted work would be deleted for good, so it refuses until git has everything.
  const dirty = here("--author", "Ada Lovelace");
  assert.equal(dirty.status, 2);
  assert.match(dirty.stderr, /nothing uncommitted or untracked/);
  assert.ok(existsSync(join(copy, "bin", "create.mjs")));
  git("add", "-A");
  git("-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "-q", "-m", "Initial commit");

  // No --owner: the repository's own remote says who owns it.
  const result = here("--author", "Ada Lovelace");
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /This repository is now the project/);

  const pkg = JSON.parse(readFileSync(join(copy, "package.json"), "utf8"));
  assert.equal(pkg.name, "from-template");
  assert.equal(pkg.mcpName, "io.github.octo-cat/from-template");
  assert.ok(existsSync(join(copy, ".git", "HEAD")) && existsSync(join(copy, "src", "server.ts")) && existsSync(join(copy, ".gitignore")));
  for (const gone of ["bin", "template", "docs"]) assert.ok(!existsSync(join(copy, gone)), gone);
  assert.equal(git("remote", "get-url", "origin").trim(), "https://github.com/octo-cat/from-template.git");
});

test("--here refuses this repository itself, and a directory that is not a copy of it", () => {
  const self = join(work, "careful-mcp-server");
  mkdirSync(self);
  cpSync(join(root, "bin"), join(self, "bin"), { recursive: true });
  cpSync(join(root, "package.json"), join(self, "package.json"));
  mkdirSync(join(self, "template"));
  cpSync(join(root, "template", "package.json"), join(self, "template", "package.json"));
  execFileSync("git", ["init", "-q", "-b", "main"], { cwd: self });
  execFileSync("git", ["remote", "add", "origin", "git@github.com:ACHultman/careful-mcp-server.git"], { cwd: self });
  const own = spawnSync(process.execPath, [join(self, "bin", "create.mjs"), "--here", ...WHO], { cwd: self, encoding: "utf8" });
  assert.equal(own.status, 2);
  assert.match(own.stderr, /careful-mcp-server itself/);
  assert.ok(existsSync(join(self, "bin", "create.mjs")));

  const other = join(work, "unrelated");
  mkdirSync(other);
  writeFileSync(join(other, "precious.txt"), "do not delete");
  const stranger = run(["--here", ...WHO], other);
  assert.equal(stranger.status, 2);
  assert.match(stranger.stderr, /not one/);
  assert.deepEqual(readdirSync(other), ["precious.txt"]);
});

test("the README and the generator's header pin this version's tag", () => {
  const { version } = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  for (const file of ["README.md", "bin/create.mjs"]) {
    const pins = [...readFileSync(join(root, file), "utf8").matchAll(/github:ACHultman\/careful-mcp-server(#[\w.-]+)?/g)].map((match) => match[1]);
    assert.ok(pins.length > 0, file);
    assert.deepEqual([...new Set(pins)], [`#v${version}`], file);
  }
  assert.match(readFileSync(join(root, "CHANGELOG.md"), "utf8"), new RegExp(`^## \\[${version.replaceAll(".", "\\.")}\\]`, "m"));
});
