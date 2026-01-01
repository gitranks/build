// The quiet check: what search answers to files and commands made from the seed.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const step = process.argv[2] ?? "";
let n = 1;
for (const ch of process.argv[3] ?? "1") n = (n * 31 + ch.charCodeAt(0)) % 2147483647;
const pick = (list) => list[(n = (n * 48271) % 2147483647 || 1) % list.length];
const said = []; // each line to print, with its step or "always"
const program = join(process.cwd(), "search.ts");
const folder = fs.mkdtempSync(join(tmpdir(), "search-check-"));
const write = (path, text) => {
  fs.mkdirSync(join(folder, path, ".."), { recursive: true });
  fs.writeFileSync(join(folder, path), text);
};

// One run of search; the answer to a line ~next between two sections starts the next.
const deadline = Date.now() + 20000;
let stopped = false;
function session(sections) {
  if (stopped || !sections.length) return;
  const timeout = Math.min(10000, deadline - Date.now());
  if (timeout < 500) {
    stopped = true;
    return said.push(["always", "the check ran out of time: search took too long to answer"]);
  }
  const input = sections.map(([, commands], i) => (i ? "~next\n" : "") + commands.map((command) => command + "\n").join("")).join("");
  const run = spawnSync(process.execPath, [program], { cwd: folder, input, encoding: "utf8", timeout });
  // NFC, so the sent line can be copied back as it is printed.
  const lines = sections.map(([, commands]) => [`sent: ${commands.join(" | ").normalize("NFC") || "nothing"}`]);
  let at = 0;
  for (const line of (run.stdout ?? "").split("\n")) {
    if (line.includes("~next")) at = Math.min(at + 1, sections.length - 1);
    else if (line.trim()) lines[at].push(line.trimEnd());
  }
  sections.forEach(([about], i) => lines[i].forEach((line) => said.push([about, line])));
  // A crash's line, paths cut to file names.
  const crash = (run.stderr ?? "").split("\n").find((line) => /^[A-Za-z]*Error\b/.test(line));
  if (crash) said.push(["always", `search crashed: ${crash.trim().replace(/(['"])[^'"]*[\\/]([^\\/'"]*)\1/g, "$1$2$1")}`]);
  if (run.status === null) {
    stopped = true;
    said.push(["always", "search did not stop when its input ended, so the check stopped there"]);
  } else if (run.status !== 0) said.push(["always", `search stopped with code ${run.status}`]);
}

// The next run's sections, one step's commands each.
let sections = [];
const add = (about, commands) => sections.push([about, commands]);
const run = () => {
  session(sections);
  sections = [];
};
add(["what-you-will-build", "save-the-index"], []);
run();
// Last, since exit stops search; the run before ends with its input.
add("read-commands", ["help", "", pick(["fly", "hello", "find"]) + " away", "exit", "help"]);
run();
try {
  fs.rmSync(folder, { recursive: true, force: true });
} catch {}

// A crash or hang first, this step's lines, the rest folded. --all prints all.
const every = process.argv[4] === "--all";
const shown = ([about]) => every || about === "always" || about === step || (Array.isArray(about) && about.includes(step));
if (every) console.log("all lines, printed with --all: never send this print, send the one without --all");
said.sort(([a], [b]) => (b === "always") - (a === "always"));
for (const line of said) if (shown(line)) console.log(line[1]);
const other = said.filter((line) => !shown(line)).map(([, text]) => text);
if (other.length) {
  const digest = createHash("sha256").update(other.join("\n"), "utf8").digest("hex").slice(0, 8);
  console.log(`${other.length} more lines (earlier steps' answers and the logs), fingerprint ${digest}: to see them, add --all at the end of the check command`);
}
