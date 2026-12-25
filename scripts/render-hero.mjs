// Redraws the picture at the top of the README from a real run.
//
//   npm run hero
//
// It runs the generator into a temporary directory, installs the project it
// wrote, and runs that project's own `npm run pedant`. The picture is the
// stdout of the two commands. The generator is given --owner and --author so
// the result does not depend on whose machine this is, and the prompt shows
// them. What is cut is marked with a "..." line: the generator's list of what
// to change to make the project yours. The two lines npm prints before a
// script ("> my-server@0.1.0 pedant" and the command) are dropped. Long lines
// are wrapped to the width of the picture. The colours are added here, since
// neither command prints any when it is not on a terminal: the commands are
// bold, the "# ..." comments are grey, and the grade is green.
//
// The audit runs with HOME and the other places a data directory could come
// from pointed at the temporary directory, so the audited server cannot touch
// real notes.
//
// Not checked in CI. It needs the network (npm install, and npx fetches
// mcp-pedant), and the audit prints how many milliseconds the first reply
// took. Run it by hand when the generator's output or the pinned mcp-pedant
// changes, look at the result, and commit it.
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { BLANK, ELLIPSIS, prompt, styled, writeHero } from "./lib/terminal-svg.mjs";

const generator = fileURLToPath(new URL("../bin/create.mjs", import.meta.url));
const NAME = "my-server";
const createArgs = [NAME, "--owner", "ACHultman", "--author", "Adam Hultman"];

const windows = process.platform === "win32";
function run(command, args, options) {
  const result = spawnSync(command, args, { encoding: "utf8", ...options });
  if (result.status !== 0) {
    console.error(`${command} ${args.join(" ")} failed`);
    console.error(result.stderr || result.stdout || result.error);
    process.exit(1);
  }
  return result.stdout.replaceAll("\r\n", "\n");
}

const scratch = mkdtempSync(join(tmpdir(), "careful-hero-"));
let created;
let audit;
try {
  created = run(process.execPath, [generator, ...createArgs], { cwd: scratch });
  const project = join(scratch, NAME);
  run("npm", ["install", "--no-audit", "--no-fund"], { cwd: project, shell: windows });
  const home = join(scratch, "home");
  const env = { ...process.env, HOME: home, USERPROFILE: home, XDG_DATA_HOME: join(home, "data"), LOCALAPPDATA: join(home, "local") };
  audit = run("npm", ["run", "pedant"], { cwd: project, shell: windows, env });
} finally {
  rmSync(scratch, { recursive: true, force: true, maxRetries: 3 });
}

const sections = (text) => text.trim().split(/\n{2,}/).map((section) => section.split("\n"));

// The generator: what it wrote and the three commands to run next. The rest is the list of what to change.
const [wrote, next, ...rest] = sections(created);
if (!wrote?.[0].startsWith(`${NAME}, for github.com/`) || !next?.some((line) => line.includes("npm run pedant")) || rest.length === 0) {
  throw new Error("the generator's output is not laid out the way this script expects");
}

// The audit, without npm's banner.
const report = sections(audit.split("\n").filter((line) => !line.startsWith("> ")).join("\n"));
const grade = report.flat().find((line) => line.startsWith("Grade "));
const scored = /^Grade (\S+) +(\d+)\/100/.exec(grade ?? "");
if (!scored) throw new Error("the audit printed no grade");

const RULES = [
  { re: /(?:^| )(# .*)$/, color: "muted" },
  { re: /^(Grade A +100\/100)/, color: "green" },
];
const body = (groups) => groups.flatMap((lines, i) => [...(i === 0 ? [] : [BLANK]), ...lines.map((line) => styled(line, RULES))]);
const quote = (arg) => (arg.includes(" ") ? `"${arg}"` : arg);

const ok = await writeHero({
  dir: fileURLToPath(new URL("../.github/readme", import.meta.url)),
  title: "careful-mcp-server",
  label: `Terminal output of two commands. First the generator writes a project called ${NAME} and lists what to run next: npm install, npm run check, npm run pedant. Then npm run pedant in that project: mcp-pedant audits the new server and reports grade ${scored[1]}, ${scored[2]} out of 100, with the list of what the audit did.`,
  build: () => [
    prompt("$", "careful-mcp-server", createArgs.map(quote).join(" ")),
    ...body([wrote, next]),
    ELLIPSIS,
    BLANK,
    prompt("$", "npm run pedant"),
    ...body(report),
  ],
});
process.exit(ok ? 0 : 1);
