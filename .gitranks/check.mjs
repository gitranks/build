// The quiet check of a step: it sends vm commands made from the seed and prints its answers. It decides
// nothing: GitRanks compares the print with what it expects.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";

const step = process.argv[2] ?? "";
let n = 1;
for (const ch of process.argv[3] ?? "1") n = (n * 31 + ch.charCodeAt(0)) % 2147483647;
const pick = (list) => list[(n = (n * 48271) % 2147483647 || 1) % list.length];
const said = []; // each line to print, with the step it is about, or "always"
// A line with each path in it cut to its file's name: '/home/ada/vm/vm.ts' gives 'vm.ts'.
const cut = (line) =>
  line
    .split(" ")
    .map((word) => {
      const last = Math.max(word.lastIndexOf("/"), word.lastIndexOf("\\"));
      return last < 0 ? word : (`'"(`.includes(word[0]) ? word[0] : "") + word.slice(last + 1);
    })
    .join(" ");
// A crash's line starts with the error's name, such as TypeError: or Error [ERR_MODULE_NOT_FOUND]:.
const isCrash = (line) => {
  const first = line.split(" ")[0].split(":")[0];
  return first.endsWith("Error") && [...first].every((c) => c.toLowerCase() !== c.toUpperCase());
};

// Start vm, send it these lines, and give back what it printed. All runs together get 20 seconds at most.
const deadline = Date.now() + 20000;
let stopped = false;
function start(lines) {
  if (stopped) return null;
  const timeout = Math.min(15000, deadline - Date.now());
  if (timeout < 500) {
    stopped = true;
    said.push(["always", "the check ran out of time: vm took too long to answer"]);
    return null;
  }
  const input = lines.map((line) => line + "\n").join("");
  const run = spawnSync(process.execPath, ["vm.ts"], { input, encoding: "utf8", timeout, maxBuffer: 16 * 1024 * 1024 });
  const crash = (run.stderr ?? "").split("\n").find(isCrash);
  if (run.status === null || run.error?.code === "ETIMEDOUT") {
    stopped = true;
    said.push(["always", "vm did not stop when its input ended, so the check stopped there"]);
  } else if (crash) said.push(["always", `vm crashed: ${cut(crash.trim())}`]);
  else if (run.status !== 0) said.push(["always", `vm stopped with code ${run.status}`]);
  return (run.stdout ?? "").split("\n").filter((line) => line.trim()).map((line) => line.trimEnd());
}

// A run whose every printed line is shown as it is, after the lines it was sent.
function alone(about, lines) {
  const printed = start(lines);
  if (!printed) return;
  said.push([about, `sent: ${lines.join(" | ") || "nothing"}`]);
  for (const line of printed.slice(0, 10)) said.push([about, line]);
}

// The other steps share one run: each command answers one line, shown beside it, a long one cut short.
const groups = [];
const short = (line) => (line.length > 110 ? `${line.slice(0, 80)}... (${line.length} characters)` : line);

alone("what-you-will-build", []);
alone("read-commands", ["help", `${pick(["fly", "jump", "go"])} away`, "exit", "help"]);
const [a, b] = pick([[12, 30], [7, 5], [40, 2], [9, 13]]);
groups.push(["read-instructions", [`asm push ${a}; push ${b}; add; print`, `asm ${pick(["fly", "mov", "jmp"])} 2`, `asm  push   ${b} ;; add ${a}`, "asm"]]);
groups.push(["check-the-operands", [`asm push ${a}; push ${b}; add; print`, "asm push", `asm add ${b}`, `asm push ${pick(["x", "1.5", "2 3"])}`, "asm push 1234567890123456"]]);
groups.push(["push-add-and-print", [`asm push ${a}; push ${b}; add; print`, `asm push ${a}; print; push -${b}; print`, `asm push ${a}; ${pick(["add", "print; print"])}`, "asm"]]);
const [x, y] = pick([[7, 2], [9, 4], [17, 5], [29, 4]]);
groups.push(["compile-a-number", [`run ${a}`, `run 00${b}`, `run ${a} ${b}`, `run ${pick(["x", "+", "("])}`, "run"]]);
groups.push(["compile-a-sum", [`run ${a} + ${b} - 1`, `run ${x}-${y}+${a}`, `run ${y} - ${x} - ${a}`, `run ${a} +`, `run ${a} ${pick(["@", "?", "&"])} ${b}`]]);
groups.push(["precedence-and-brackets", ["run 2 + 3 * 4", `run (${a} + ${b}) * 2`, `run ${a} - ${x} / ${y}`, `run (0 - ${x}) / ${y}`, `run ${a} / (${b} - ${b})`, "run 999999999 * 999999999 * 99", `run (${a} + 1`, `run ${"(".repeat(41)} 1 ${")".repeat(41)}`]]);
const huge = pick([70000, 123456, 1000000]);
groups.push(["instructions-as-bytes", [`bytes ${a} + ${b}`, "bytes 2 + 3 * 4", `bytes ${a} * ${a} + ${b}`, `bytes ${huge}`, `run ${huge} + 1`]]);
groups.push(["run-the-bytes", [`dis ${a} + ${b}`, "dis 2 + 3 * 4", `dis (${a} - 1) * ${b}`, `dis ${huge} * 2`]]);
groups.push(["trace-the-stack", [`trace ${a} + ${b} * 2`, `trace ${x} / (${y} - ${y})`, "trace 1 + 2 + 3 + 4 + 5 + 6 + 7 + 8", `asm push ${a}; print; ${pick(["add", "print"])}`]]);
const v = pick(["x", "count", "total_2"]);
groups.push(["variables-in-slots", [`run ${v} = ${a}; y = ${v} * 2; ${v} + y`, `run ${v} = ${a}; ${v} = ${v} + ${b}; ${v}`, `run ${pick(["y", "size", "Count"])} + 1`, `dis ${v} = ${a}; ${v} + 1`, `asm push ${b}; store 3; load 3; load 3; mul; print`, "asm load 300"]]);
groups.push(["compare-two-numbers", [`run ${a} < ${b}; ${b} < ${a}`, `run ${a} == ${a}; ${a} != ${a}`, "run 1 + 2 < 2 * 2", `dis ${v} = ${a}; ${v} >= ${b}`, "run 3 <= 3; 4 >= 5; 2 > 1"]]);
const w = pick([0, 1]);
groups.push(["jump-in-the-bytecode", [`asm push ${w}; jump_if_false 10; push ${a}; print; push ${b}; print`, `asm jump 7; push ${a}; print; push ${b}; print`, `asm push ${x}; jump 1`, `asm push ${x}; jump 5`, "asm jump 0", "asm jump 2"]]);
groups.push(["if-and-else", [`run ${v} = ${a}; if ${v} > ${b} { 1 } else { 2 }`, `run if ${a} < 0 { 1 } ${b}`, `run if ${a} > 0 { 1 } ${b}`, `dis ${v} = ${a}; if ${v} < ${b} { 3 } else { 4 }`, `run if 1 { 2`]]);
const top = pick([3, 4, 5]);
groups.push(["while-loops", [`run i = 0; while i < ${top} { i = i + 1; i }`, `run n = ${top}; s = 0; while n > 0 { s = s + n; n = n - 1 } s`, `dis i = 0; while i < ${top} { i = i + 1 }`, "run while 1 { }"]]);
groups.push(["call-and-return", [`asm jump 7; push ${a}; ret; call 3; print`, `asm jump 7; push ${a}; ret; call 3; call 3; add; print`, `asm ret; push ${a}; print`, "asm call 0"]]);
const f = pick(["seven", "answer", "get_it"]);
groups.push(["compile-functions", [`run fn ${f}() { return ${a} } ${f}()`, `run fn ${f}() { k = ${b}; return k * 2 } ${f}() + 1`, `dis fn ${f}() { return ${x} } ${f}()`, `run fn ${f}() { ${a} } ${f}()`, `run return ${a}`]]);
const fib = "fn fib(n) { if n < 2 { return n } return fib(n - 1) + fib(n - 2) }";
groups.push(["arguments-and-recursion", [`run fn sq(n) { return n * n } sq(${a})`, `run ${fib} fib(${pick([10, 12, 15])})`, `run fn minus(a, b) { return a - b } minus(${a}, ${b})`, `run fn one(a) { return a } one(${a}, ${b})`, "dis fn sub(a, b) { return a - b } sub(1, 2)", `run fn deep(n) { return 1 + deep(n + 1) } deep(${a})`]]);
groups.push(["count-the-instructions", [`stats ${a} + ${b} * 2`, `stats i = 0; while i < ${top} { i = i + 1 }`, `stats ${fib} fib(${pick([5, 6, 7])})`, "stats fn f() { return 1 }", "stats"]]);
const loop = `i = 0; s = 0; while i < ${top * 2} { if i < ${top} { s = s + i } else { s = s + 2 * ${b} } i = i + 1 } s`;
const down = `fn down(n) { if n == 0 { return 0 } return down(n - 1) }`;
groups.push(["count-both-ways", [`compare ${a} + ${b} * 2`, `compare ${loop}`, `compare ${a} / 0`, `compare ${down} down(${pick([5, 8])})`]]);
groups.push(["fold-constants", [`dis ${a} + ${b} * 2`, `compare ${v} = 60 * 60 * ${pick([24, 12])}; ${v}`, `dis ${a} / 0`, `dis ${v} = 1; ${v} * (2 + ${b})`, `bytes 1 + 2`]]);
groups.push(["jumps-to-jumps", [`dis x = ${w}; while x { if x { x = 0 } }`, `compare ${loop}`, `compare i = 0; while i < ${top * 2} { i = i + 1; if i == 2 { i = i + 1 } } i`]]);
groups.push(["a-superinstruction", [`dis ${v} = 1; ${v} + ${a}`, `dis ${v} = 1; ${a} + ${v}`, `compare i = 0; while i < ${top} { i = i + 1 } i`, `trace ${v} = ${b}; ${v} + 1`, `run ${v} = 9007199254740; ${v} * 999 + 999999999999999`]]);
groups.push(["tail-calls", [`run ${down} down(${pick([150, 200, 500])})`, `compare ${down} down(${pick([20, 50])})`, `run fn sum(n, s) { if n == 0 { return s } return sum(n - 1, s + n) } sum(${pick([300, 400])}, 0)`, "dis fn f(n) { return f(n) } 1", `run fn deep(n) { return 1 + deep(n + 1) } deep(${a})`, "run fn f(n, s) { if s { t = 7 } if n == 0 { return t } return f(n - 1, 0) } f(1, 1)"]]);

// Send every group's commands in one run, then match each command with the line it was answered with.
const sent = groups.flatMap(([, lines]) => lines);
const printed = start(sent);
if (printed) {
  const answers = printed.filter((line) => line !== "vm: ready. Type help for the commands.");
  let i = 0;
  for (const [about, lines] of groups) {
    said.push([about, `sent: ${lines.length} commands, each shown with -> and vm's answer`]);
    for (const line of lines) said.push([about, `${short(line)} -> ${answers[i++] ?? "(no answer)"}`]);
  }
  if (answers.length > sent.length) {
    said.push(["always", `vm printed ${answers.length - sent.length} lines more than the commands it was sent: each answer is one line`]);
  }
}
// Ten or more of one character in a row, such as (((( or 9999, is shown as the character, × and how many: a long run
// is easy to miscount when the print is copied.
for (const line of said) line[1] = line[1].replace(/(\S)\1{9,}/gu, (run, ch) => `${ch}×${[...run].length}`);

// This step's lines are printed whole, and the others folded into one line with a fingerprint. --all prints all.
const every = process.argv[4] === "--all";
const shown = ([about]) => every || about === "always" || about === step;
if (every) console.log("all lines, printed with --all: never send this print, send the one without --all");
for (const line of said) if (shown(line)) console.log(line[1]);
const other = said.filter((line) => !shown(line)).map(([, text]) => text);
if (other.length) {
  const digest = createHash("sha256").update(other.join("\n"), "utf8").digest("hex").slice(0, 8);
  console.log(`${other.length} more lines (earlier steps' answers and the logs), fingerprint ${digest}: to see them, add --all at the end of the check command`);
}
