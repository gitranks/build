// The quiet check of a step: it sends sheet commands made from the seed and prints what sheet answered.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const step = process.argv[2] ?? "";
let n = 1;
for (const ch of process.argv[3] ?? "1") n = (n * 31 + ch.charCodeAt(0)) % 2147483647;
const pick = (list) => list[(n = (n * 48271) % 2147483647 || 1) % list.length];
const said = []; // each line to print, with the step it is about, or "always"
const root = fs.mkdtempSync(join(tmpdir(), "sheet-check-"));
const SHEET = resolve("sheet.ts");

// One run of sheet: each step's commands come after the line check, an unknown command whose answer says where that
// step's answers start. All the runs get 20 seconds; a sheet that does not stop ends the check.
const deadline = Date.now() + 20000;
let stopped = false;
function run(folder, groups, head = "read-commands") {
  const timeout = Math.min(8000, deadline - Date.now());
  if (!stopped && timeout < 500) said.push(["always", "the check ran out of time: sheet took too long to answer"]);
  if (stopped || timeout < 500) return (stopped = true);
  fs.mkdirSync(join(root, folder), { recursive: true });
  const input = groups.flatMap(([, lines]) => ["check", ...lines, ""]).join("\n");
  const out = spawnSync(process.execPath, [SHEET], { cwd: join(root, folder), input, encoding: "utf8", timeout });
  const sent = (g) => said.push([groups[g][0], `sent: ${groups[g][1].join(" | ")}`]);
  let g = -1;
  for (const line of (out.stdout ?? "").split("\n")) {
    if (line.startsWith("unknown command: check") && g < groups.length - 1) sent(++g);
    else if (line.trim()) said.push([g < 0 ? head : groups[g][0], line.trimEnd()]);
  }
  for (g++; g < groups.length; g++) sent(g), said.push([groups[g][0], "sheet stopped before these commands"]);
  // A crash's line, each path in it cut to its file's name: a path in quotes may hold spaces.
  const crash = (out.stderr ?? "").split("\n").find((line) => /^[A-Za-z]*Error\b/.test(line));
  const cut = (line) => line.replace(/(['"])[^'"]*[\\/]([^\\/'"]*)\1/g, "$1$2$1").replace(/(?:[A-Za-z]:)?[\\/]\S*[\\/]([^\\/\s]+)/g, "$1");
  if (crash) said.push(["always", `sheet crashed: ${cut(crash.trim())}`]);
  if (out.status === null) said.push(["always", "sheet did not stop when its input ended, so the check stopped there"]);
  else if (out.status !== 0) said.push(["always", `sheet stopped with code ${out.status}`]);
  stopped = out.status === null;
}
const groups = []; // each step's commands, all sent to one sheet, in order
const add = (about, ...lines) => groups.push([about, lines]);
add("set-and-get", "set a1 hello", `set ${pick(["B2", "C7", "D4"])} ${pick(["one  two", "Ada", "42 cats"])}`, "get A1", "get Q9", "set B9", "get");
add("cell-addresses", `get ${pick(["AA10", "AB3", "ZZ1"])}`, `set ${pick(["A0", "1A", "ABCD1"])} x`, `get ${pick(["A01", "b"])}`, "get");
add("numbers-and-text", `set C1 ${pick(["007", "2.50", "-0"])}`, `set C2 ${pick(["0.123456", "1.99996", "-3.14159"])}`, `set C3 ${pick(["12abc", "1,000", "1e5"])}`, `set C4 ${pick(["0001234567890123456", "9007199254740993"])}`);
add("show-the-grid", `set AA${pick([1, 2])} ${pick(["far", "right"])}`, "show");
const tokens = [`tokens =${pick(["a1*(2+$B$3)", "SUM(A1:B2)/-4.5", "IF(A1>=2,1,0)"])}`, `tokens ${pick(["1 + 2 # 3", "=A1 & B1", "=5%"])}`];
add("cut-into-tokens", ...tokens, "tokens", `set D1 =${pick(["1 + 2*3", "7 - 2 / 4"])}`);
add("parse-with-precedence", `tree =${pick(["1+2*3", "2*3-4/5", "8-4-2"])}`, `tree ${pick(["1+", "2 3", "*4"])}`);
add("parentheses-and-minus", `tree =${pick(["(1+2)*3", "2*(3-4)/5", "8-(4-2)"])}`, `tree =-${pick([2, 7])}*-(3+4)`, "tree =(1+2");
const E = [pick(["1+2*3", "2*-3+10", "-(4-6)*3"]), pick(["7/2", "1/3", "2/3"]), "0.1+0.2", pick(["1/0", "2/(1-1)"])];
E.push(pick(["99999999*99999999", "1000000*1000000000"]), pick(["1+", "(2*3"]));
add("work-it-out", ...E.map((formula, i) => `set E${i + 1} =${formula}`));
const F = ["=F1+F1", "=F2+F2", "=F3+F3"].map((formula, i) => `set F${i + 2} ${formula}`);
add("read-other-cells", `set F1 ${pick([2, 3, 5])}`, ...F, "get F4", "set F5 =A1*2", "set F6 =E4+1", `set F7 =${pick(["G9", "Z99"])}+1`);
add("keep-the-values", "get F4", "get F4", `set ${pick(["H1", "H2"])} 1`, "get F4");
add("who-reads-whom", "deps F2", `deps ${pick(["F1", "A1", "E4"])}`, `deps ${pick(["Q1", "Z9"])}`, "set F3 =F1*10", "deps F2", "set F3 =F2+F2", "set G1 =F1+1", "deps F1");
add("recalculate-what-changed", `set F1 ${pick([4, 6, 10])}`, `set ${pick(["H1", "H2"])} 2`, "set G1 =F2+F3", "set F1 1");
add("find-a-cycle", "set I1 =I2+1", "set I2 =I1*2", "set I3 =I1+1", "set I5 =1/0+I2", `set I1 ${pick([5, 7])}`, `set I4 =${pick(["I4+1", "I4*2"])}`);
const SUM = ["SUM(1, 2*3, F1)", pick(["TOTAL(1)", "price*2", "SUMM(F1)"]), "SUM()", pick(["SUM(1,", "SUM(1 2)"])];
add("call-a-function", ...SUM.map((formula, i) => `set M${i + 1} =${formula}`));
const L = [`set L1 ${pick([2, 3, 5])}`, `set L2 ${pick([10, 20])}`, "set L3 words", "set M5 =SUM(L1:L3)", `set L3 ${pick([1, 4])}`];
add("sum-a-range", ...L, "set M6 =L1:L2");
const M = ["AVERAGE(L1:L3)", "MIN(L1:L3)+MAX(L1:L3)*10", "COUNT(L1:L3, A1:A3)", `AVERAGE(${pick(["N1:N3", "Q5:Q9"])})`, "IF(L1>L2, L1, L2)"];
M.push(`IF(${pick(["L1<>L1", "L1>=L2*100"])}, 1/0, ${pick([42, 7])})`);
add("more-functions-and-if", ...M.map((formula, i) => `set M${i + 7} =${formula}`));
const file = pick(["book.sheet", "week.sheet", "my.sheet"]);
add("save-to-a-file", "save", `save ${file}`);
add("read-commands", "help", "", `${pick(["fly", "hello", "sum"])} away`, "exit", "help"); // last: exit stops sheet
run("main", groups);
const saved = fs.existsSync(join(root, "main", file)) ? fs.readFileSync(join(root, "main", file), "utf8") : "";
for (const line of saved.split("\n")) if (/^(C1|C4|D1|E2|M5) /.test(line)) said.push(["save-to-a-file", `${file}: ${line}`]);
run("main", [["load-it-back", [`load ${pick(["missing.sheet", "none.sheet"])}`, `load ${file}`, "get M5", "get C1"]]], "setup");
try {
  fs.rmSync(root, { recursive: true, force: true });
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
