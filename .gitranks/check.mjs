// The quiet check: it runs the limiter on commands made from the seed and prints each answer. GitRanks compares.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";

const step = process.argv[2] ?? "";
let n = 1;
for (const ch of process.argv[3] ?? "1") n = (n * 31 + ch.charCodeAt(0)) % 2147483647;
const pick = (list) => list[(n = (n * 48271) % 2147483647 || 1) % list.length];
const said = []; // each line to print, with the step it is about, or "always"
const READY = "limiter: ready. Type help for the commands.";
const cut = (line) => line.replace(/(['"])[^'"]*[\\/]([^\\/'"]*)\1/g, "$1$2$1").replace(/(?:[A-Za-z]:)?[\\/]\S*[\\/]([^\\/\s]+)/g, "$1");

// Run the limiter once on these lines. All runs share 20 seconds, and a limiter that hangs ends the check.
const deadline = Date.now() + 20000;
let stopped = false;
function start(lines) {
  if (stopped) return null;
  const timeout = Math.min(10000, deadline - Date.now());
  if (timeout < 500) {
    stopped = true;
    said.push(["always", "the check ran out of time: the limiter took too long to answer"]);
    return null;
  }
  const input = lines.map((line) => line + "\n").join("");
  const run = spawnSync(process.execPath, ["limiter.ts"], { input, encoding: "utf8", timeout, maxBuffer: 16 * 1024 * 1024 });
  // A crash's line, with each path in it cut to its file's name.
  const crash = (run.stderr ?? "").split("\n").find((line) => /^[A-Za-z]*Error\b/.test(line));
  if (crash) said.push(["always", `the limiter crashed: ${cut(crash.trim())}`]);
  if (run.status === null || run.error?.code === "ETIMEDOUT") {
    stopped = true;
    said.push(["always", "the limiter did not stop when its input ended, so the check stopped there"]);
  } else if (run.status !== 0) said.push(["always", `the limiter stopped with code ${run.status}`]);
  return (run.stdout ?? "").split("\n").filter((line) => line.trim()).map((line) => line.trimEnd());
}

// A run whose every printed line is shown as it is, after the lines it was sent.
function alone(about, lines) {
  const printed = start(lines);
  if (!printed) return;
  said.push([about, `sent: ${lines.join(" | ") || "nothing"}`]);
  for (const line of printed.slice(0, 12)) said.push([about, line]);
}

alone("what-you-will-build", []);
alone("read-commands", ["help", "", pick(["fly", "hello", "throttle"]) + " away", "exit", "help"]);

// This step's lines in full; the rest folded into one line with a fingerprint. --all prints every line.
const every = process.argv[4] === "--all";
const shown = ([about]) => every || about === "always" || about === step;
if (every) console.log("all lines, printed with --all: never send this print, send the one without --all");
for (const line of said) if (shown(line)) console.log(line[1]);
const other = said.filter((line) => !shown(line)).map(([, text]) => text);
if (other.length) {
  const digest = createHash("sha256").update(other.join("\n"), "utf8").digest("hex").slice(0, 8);
  console.log(`${other.length} more lines (earlier steps' answers and the logs), fingerprint ${digest}: to see them, add --all at the end of the check command`);
}
