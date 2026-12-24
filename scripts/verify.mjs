#!/usr/bin/env node
// The slow half of the tests: generate a project, install it from its
// lockfile, and run everything a generated project's own CI runs.
//
//   node scripts/verify.mjs                  into a temp directory, removed afterwards
//   node scripts/verify.mjs <dir>            into <dir>, kept (CI audits it next)
//   node scripts/verify.mjs --pedant         also run the mcp-pedant audit (network)
//   node scripts/verify.mjs --mcpb           also build the MCP Bundle (network)
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { envPrefixOf } from "../bin/create.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const flags = new Set(process.argv.slice(2).filter((arg) => arg.startsWith("--")));
const [given] = process.argv.slice(2).filter((arg) => !arg.startsWith("--"));
const scratch = given ? undefined : mkdtempSync(join(tmpdir(), "careful-verify-"));
const dir = given ? resolve(given) : join(scratch, "sample-server");

const windows = process.platform === "win32";
function run(command, args, options = {}) {
  console.log(`\n$ ${command} ${args.join(" ")}`);
  execFileSync(command, args, { cwd: dir, stdio: "inherit", shell: windows, ...options });
}

try {
  run(process.execPath, [join(root, "bin", "create.mjs"), dir, "--owner", "ACHultman", "--author", "Adam Hultman"], { cwd: root, shell: false });
  // npm ci, not npm install: the lockfile the template ships has to be the one that works.
  run("npm", ["ci", "--no-audit", "--no-fund"]);
  run("npm", ["run", "check"]);
  if (flags.has("--pedant")) {
    // The same audit the generated CI runs, at the tag the generated CI pins.
    const ci = readFileSync(join(dir, ".github", "workflows", "ci.yml"), "utf8");
    const tag = /ACHultman\/mcp-pedant@(v[\d.]+)/.exec(ci)?.[1];
    // The audited server gets a short list of variables. Name the one that keeps it out of your real notes.
    const variable = `${envPrefixOf(basename(dir))}_DATA_DIR`;
    const env = { ...process.env, [variable]: join(dir, "build", "pedant-notes") };
    run("npx", ["-y", "--allow-git=root", `github:ACHultman/mcp-pedant#${tag}`, "--fail-on", "low", "--probe-writes", "--pass-env", variable, "--", "node", "dist/index.js"], { env });
  }
  if (flags.has("--mcpb")) run("npm", ["run", "mcpb"]);
  console.log(`\nok: a generated project installs and passes its own checks${given ? ` (${dir})` : ""}`);
} finally {
  if (scratch) rmSync(scratch, { recursive: true, force: true, maxRetries: 3 });
}
