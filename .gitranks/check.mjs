// The quiet check of a step: it starts server a few times, each time with commands made from the seed, and prints
// what server answered. It decides nothing: GitRanks compares the print with what it expects. server has no real
// clock and no real model, so every run goes the same way.
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import { availableParallelism, tmpdir } from "node:os";
import { join } from "node:path";

const step = process.argv[2] ?? "";
let n = 1;
for (const ch of process.argv[3] ?? "1") n = (n * 31 + ch.charCodeAt(0)) % 2147483647;
const pick = (list) => list[(n = (n * 48271) % 2147483647 || 1) % list.length];
const said = []; // each line to print, with the step it is about, or "always"
const folder = fs.mkdtempSync(join(tmpdir(), "server-check-"));
const cut = (line) => line.replace(/(['"])[^'"]*[\\/]([^\\/'"]*)\1/g, "$1$2$1").replace(/(?:[A-Za-z]:)?[\\/]\S*[\\/]([^\\/\s]+)/g, "$1");
const runs = []; // each run of server, in order

// A run of server with these commands sent to it. The runs may go side by side; what each printed is read in order
// at the end.
function session(about, commands) {
  runs.push({ about, commands });
}

// Start server once, send it the commands, and give back its code (null when it did not stop in time), its output
// and its errors. Files, not pipes: a program server started and left running can not keep the check waiting.
function start(run, timeout) {
  return new Promise((done) => {
    const out = join(folder, `run${runs.indexOf(run)}`);
    const files = [fs.openSync(`${out}.out`, "w"), fs.openSync(`${out}.err`, "w")];
    const child = spawn(process.execPath, ["server.ts"], { stdio: ["pipe", ...files] });
    for (const file of files) fs.closeSync(file);
    let late = false;
    const timer = setTimeout(() => {
      late = true;
      child.kill();
    }, timeout);
    const read = (end) => fs.readFileSync(`${out}.${end}`, "utf8");
    child.on("exit", (code) => {
      clearTimeout(timer);
      done({ code: late ? null : code, stdout: read("out"), stderr: read("err") });
    });
    child.stdin.on("error", () => {});
    child.stdin.end(run.commands.map((command) => command + "\n").join(""));
  });
}

// Every run, 4 at a time at most. All of them together get 25 seconds, and each run 5 seconds: a server that
// crashes or does not stop starts no new run, since the next runs would fail the same way.
async function runAll() {
  const deadline = Date.now() + 25000;
  const waiting = [...runs];
  let failed = false;
  const lane = async () => {
    for (let run = waiting.shift(); run && !failed; run = waiting.shift()) {
      const timeout = Math.min(5000, deadline - Date.now());
      if (timeout < 500) break;
      run.result = await start(run, timeout);
      if (/^[A-Za-z]*Error\b/m.test(run.result.stderr) || run.result.code === null) failed = true;
    }
  };
  await Promise.all(Array.from({ length: Math.max(2, Math.min(4, availableParallelism())) }, lane));
}

session("what-you-will-build", []);
session("read-commands", ["help", "", pick(["fly", "hello", "batch"]) + " now", "exit", "help"]);
const [ana, bob, cy, dan] = pick([["ana", "bob", "cy", "dan"], ["eve", "fay", "gus", "hal"], ["ivy", "jon", "kim", "lee"]]);
session("a-queue-of-requests", [`send ${ana} ${pick([3, 4, 7])}`, `send ${bob} 1`, "send", `send ${cy} ${pick(["0", "51", "two"])}`, `send ${cy} 2 more`, `send ${dan} 50`]);
const gap = pick([20, 30, 45]);
session("a-clock-of-its-own", ["status", `send ${ana} 3`, `tick ${gap}`, `send ${bob} 2`, "tick 25", "status", `tick ${pick(["0", "60001"])}`, "tick soon"]);
const long = pick([2, 3, 4]);
session("a-slow-model", [`send ${ana} ${long}`, `send ${bob} 2`, `tick ${long * 50 - 10}`, "status", "tick 200"]);
session("stream-the-tokens", [`send ${ana} ${long}`, `send ${bob} 1`, `tick ${long * 50 - 30}`, "status", "tick 80"]);
const per = pick([400, 80]);
session("count-tokens-a-second", ["report", `send ${ana} ${long}`, `send ${bob} 1`, `tick ${(long + 1) * per}`, "report"]);
session("measure-the-waits", [`send ${ana} 1`, `tick ${gap}`, `send ${bob} 3`, "tick 300", "report"]);
session("a-batch-by-size", [`send ${ana} 2`, `send ${bob} 1`, `send ${cy} ${long}`, "tick 300", `send ${dan} 1`, `send ${ana} 2`, "tick 400"]);
const four = [cy, dan, ana, bob].map((caller) => `send ${caller} 1`);
session("a-deadline-to-start", [`send ${ana} 1`, `tick ${gap}`, `send ${bob} 1`, `tick ${pick([200, 300])}`, ...four, "tick 100"]);
session("replies-of-different-lengths", [`send ${ana} 3`, `send ${bob} ${pick([1, 2])}`, "tick 400", "report"]);
session("join-and-leave-at-each-step", [`send ${ana} ${long}`, `send ${bob} 1`, `send ${cy} 1`, `send ${dan} 1`, `send ${cy} 2`, "tick 400"]);
const big = pick([20, 25, 30]);
session("refuse-when-the-queue-is-full", [`send ${ana} ${big}`, `send ${bob} ${35 - big}`, `send ${cy} 6`, `send ${cy} 5`, `send ${dan} 1`, "tick 100", `send ${dan} 30`, "status"]);
const at = pick([130, 170]);
session("a-caller-who-leaves", [`send ${ana} 3`, `send ${bob} 2`, `tick ${at}`, `send ${cy} 1`, "cancel r3", "cancel r2", `tick ${230 - at}`, "report"]);
const longest = pick([5, 6]);
session("callers-who-give-up", [`send ${ana} 4`, `send ${bob} 4`, `send ${cy} 4`, `send ${dan} ${longest}`, "tick 20", `send ${ana} 1`, "tick 300"]);
session("a-model-step-fails", [`send ${ana} ${pick([3, 4])}`, "tick 140", `send ${bob} 1`, "tick 10", `send ${cy} 1`, "fail", "tick 200"]);
session("a-fair-share-for-each-caller", [`send ${bob} 1`, `send ${cy} 3`, `send ${cy} 3`, `send ${cy} 1`, `send ${bob} 1`, `send ${bob} 1`, "tick 400"]);
session("choose-a-batch-size", ["compare", `compare ${pick([0, 50, 100, 300])}`, `compare ${pick(["1001", "-1"])}`, "compare fast"]);
await runAll();

// What each run printed, in order. A run that crashed or did not stop ends the print there.
for (const run of runs) {
  if (!run.result) {
    said.push(["always", "the check ran out of time: server took too long to answer"]);
    break;
  }
  const { code, stdout, stderr } = run.result;
  said.push([run.about, `sent: ${run.commands.join(" | ") || "nothing"}`]);
  // What server printed but its greeting, 13 lines at most: a server that prints without end must not flood the check.
  const printed = stdout.split("\n").filter((line) => line.trim() && line !== "server: ready. Type help for the commands.");
  for (const line of printed.slice(0, 13)) said.push([run.about, line.trimEnd()]);
  if (printed.length > 13) said.push([run.about, `and ${printed.length - 13} more lines`]);
  // A crash's line, with each path in it cut to its file's name.
  const crash = stderr.split("\n").find((line) => /^[A-Za-z]*Error\b/.test(line));
  if (crash) said.push(["always", `server crashed: ${cut(crash.trim())}`]);
  if (code === null) said.push(["always", "server did not stop when its input ended, so the check stopped there"]);
  else if (code !== 0) said.push(["always", `server stopped with code ${code}`]);
  if (crash || code === null) break;
}
try {
  fs.rmSync(folder, { recursive: true, force: true });
} catch {}

// What this step adds is printed whole. Every other line goes into one line with a fingerprint (a hash), so the
// print stays short. With --all, every line is printed, after a first line that says this print is only to look at.
const every = process.argv[4] === "--all";
const shown = ([about]) => every || about === "always" || about === step;
if (every) console.log("all lines, printed with --all: never send this print, send the one without --all");
for (const line of said) if (shown(line)) console.log(line[1]);
const other = said.filter((line) => !shown(line)).map(([, text]) => text);
if (other.length) {
  const digest = createHash("sha256").update(other.join("\n"), "utf8").digest("hex").slice(0, 8);
  console.log(`${other.length} more lines (earlier steps' answers), fingerprint ${digest}: to see them, add --all at the end of the check command`);
}
