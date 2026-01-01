// The quiet check of a step: it starts jobs a few times, each time with commands made from the seed and a log
// file of its own, and prints what jobs answered. It decides nothing: GitRanks compares the print with what it
// expects. jobs has no real clock and no real workers running at once, so every run goes the same way.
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
const folder = fs.mkdtempSync(join(tmpdir(), "jobs-check-"));
const cut = (line) => line.replace(/(['"])[^'"]*[\\/]([^\\/'"]*)\1/g, "$1$2$1").replace(/(?:[A-Za-z]:)?[\\/]\S*[\\/]([^\\/\s]+)/g, "$1");
const runs = []; // in order: each run of jobs, or a log to read once the runs are done
let logs = 0;

// A run of jobs with a log file, these commands sent to it. Runs with a log of their own may go side by side;
// runs that share a log go one after another, in order. What each printed is read in order at the end.
function session(about, commands, log = `run${++logs}.log`) {
  runs.push({ about, commands, log: join(folder, log) });
}

// Start jobs once, send it the commands, and give back its code (null when it did not stop in time), its output
// and its errors. Files, not pipes: a program jobs started and left running can not keep the check waiting.
function start(run, timeout) {
  return new Promise((done) => {
    const out = `${run.log}.${runs.indexOf(run)}`;
    const files = [fs.openSync(`${out}.out`, "w"), fs.openSync(`${out}.err`, "w")];
    const child = spawn(process.execPath, ["jobs.ts", "--file", run.log], { stdio: ["pipe", ...files] });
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

// Every run, 4 at a time at most. All of them together get 25 seconds, and each run 5 seconds: a jobs that
// crashes or does not stop starts no new run, since the next runs would fail the same way.
async function runAll() {
  const deadline = Date.now() + 25000;
  const chains = [];
  for (const run of runs.filter((run) => run.commands)) {
    const chain = chains.find((each) => each[0].log === run.log);
    if (chain) chain.push(run);
    else chains.push([run]);
  }
  let failed = false;
  const lane = async () => {
    for (let chain = chains.shift(); chain && !failed; chain = chains.shift()) {
      for (const run of chain) {
        const timeout = Math.min(5000, deadline - Date.now());
        if (timeout < 500) break;
        run.result = await start(run, timeout);
        const crashed = /^[A-Za-z]*Error\b/m.test(run.result.stderr);
        if (crashed || run.result.code === null) {
          failed = true;
          break;
        }
      }
    }
  };
  await Promise.all(Array.from({ length: Math.max(2, Math.min(4, availableParallelism())) }, lane));
}

session("what-you-will-build", []);
session("read-commands", ["help", "", pick(["fly", "hello", "remember"]) + " away", "exit", "help"]);
const first = pick(["send email", "resize photo", "make report"]);
const second = pick(["backup files", "ping site", "clean cache"]);
session("add-a-job", ["status", `add ${first}`, `add ${second}`, "add", "status"]);
session("work-a-job", [`add ${first}`, `add ${second}`, "work", `work ${pick(["w2", "w3", "w7"])}`, "work", "status"]);
const third = pick(["call home", "print bill", "sync notes"]);
const thing = pick(["upload", "invoice", "export"]);
session("a-job-that-fails", [`add broken ${thing}`, `add ${third}`, "work", "work", "work", "status"]);
session("a-job-that-fails", [`add flaky ${thing}`, "work", "work", "work"]);
session("a-dead-letter-list", ["dead", `add broken ${thing}`, `add ${third}`, "work", "work", "work", "work", "dead"]);
const later = pick([10, 20, 45]);
session("a-clock-and-later-jobs", [`later ${later} ${first}`, `add ${second}`, "work", "status", `tick ${later}`, "work", "status", `tick ${pick(["0", "soon", "-5"])}`]);
session("wait-before-a-retry", [`add flaky ${thing}`, "work", "work", "tick 10", "work", "tick 10", "work"]);
const before = ["mail ada", "mail bob"].slice(0, pick([0, 1, 2]));
const works = [...before, "", ""].map(() => "work");
session("back-off-with-jitter", [...before.map((job) => `add ${job}`), `add flaky ${thing}`, `add broken ${third}`, ...works, "tick 40", "work", "work"]);
const worker = pick(["w2", "w4", "w8"]);
session("a-worker-dies", [`add ${first}`, `add ${second}`, `crash ${worker}`, "work", "status", "tick 60", "work"]);
const early = pick([20, 25]);
session("a-visibility-timeout", [`add ${first}`, `crash ${worker}`, `tick ${early}`, "status", `tick ${30 - early}`, "crash", "tick 30", "crash", "tick 30"]);
session("idempotent-work", [`add ${second}`, `crash ${worker}`, "tick 30", "work", `add broken ${thing}`, "crash", "tick 30", "work"]);
session("no-duplicate-jobs", [`add ${first}`, `add ${first}`, `add ${second}`, "work", `add ${first}`, "status"]);
session("urgent-jobs", [`add ${first}`, `add ${second}`, `urgent ${third}`, "status", "work", "work", "work", "urgent"]);
const kind = pick(["mail", "text", "call"]);
session("a-full-queue", [1, 2, 3, 4, 5, 6].map((i) => `add ${kind} ${i}`).concat(["work", `add ${kind} 6`]));
session("write-it-down", [`add ${first}`, "work", `later ${later} ${second}`, "tick 10"], "kept.log");
runs.push({ about: "write-it-down", read: join(folder, "kept.log") });
session("read-it-back", [`add ${first}`, `add ${second}`, `crash ${worker}`, "tick 10"], "again.log");
session("read-it-back", ["status", "tick 20", "work", "work"], "again.log");
session("two-workers-race", [`add ${first}`, `add ${second}`, "race", "status"]);
session("take-a-job-atomically", [`add ${first}`, `add ${second}`, "race", `add ${third}`, "race"]);
const period = pick([20, 30, 60]);
const task = pick(["backup", "report", "cleanup"]);
session("every-few-seconds", [`every ${period} ${task}`, `tick ${period}`, "work", `tick ${period * 3}`, `every ${pick(["0", "often", "-1"])} ${task}`]);
session("skip-missed-runs", [`every ${period} ${task}`, `tick ${period * pick([3, 4, 5]) + 5}`, "schedules", `tick ${period}`, "status"]);
session("no-overlap", [`every ${period} ${task}`, `tick ${period}`, `tick ${period}`, "work", `tick ${period}`, "status"]);
session("stop-a-schedule", [`every ${period} ${task}`, `every ${period * 2} ${first}`, "stop s1", "stop s1", `stop ${pick(["s9", "x", "s0"])}`, `tick ${period * 2}`, "schedules"]);
session("schedules-in-the-log", [`every ${period} ${task}`, `every ${period * 2} ${first}`, "stop s2", `tick ${period}`], "plan.log");
session("schedules-in-the-log", ["schedules", "work", `tick ${period}`], "plan.log");
await runAll();

// What each run printed, in order. A run that crashed or did not stop ends the print there.
for (const run of runs) {
  if (run.read) {
    const text = fs.existsSync(run.read) ? fs.readFileSync(run.read, "utf8") : "";
    for (const line of text.split("\n").filter((line) => line)) said.push([run.about, `jobs.log: ${line}`]);
    continue;
  }
  if (!run.result) {
    said.push(["always", "the check ran out of time: jobs took too long to answer"]);
    break;
  }
  const { code, stdout, stderr } = run.result;
  said.push([run.about, `sent: ${run.commands.join(" | ") || "nothing"}`]);
  // What jobs printed but its greeting, 13 lines at most: a jobs that prints without end must not flood the check.
  const printed = stdout.split("\n").filter((line) => line.trim() && line !== "jobs: ready. Type help for the commands.");
  for (const line of printed.slice(0, 13)) said.push([run.about, line.trimEnd()]);
  if (printed.length > 13) said.push([run.about, `and ${printed.length - 13} more lines`]);
  // A crash's line, with each path in it cut to its file's name.
  const crash = stderr.split("\n").find((line) => /^[A-Za-z]*Error\b/.test(line));
  if (crash) said.push(["always", `jobs crashed: ${cut(crash.trim())}`]);
  if (code === null) said.push(["always", "jobs did not stop when its input ended, so the check stopped there"]);
  else if (code !== 0) said.push(["always", `jobs stopped with code ${code}`]);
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
  console.log(`${other.length} more lines (earlier steps' answers and the logs), fingerprint ${digest}: to see them, add --all at the end of the check command`);
}
