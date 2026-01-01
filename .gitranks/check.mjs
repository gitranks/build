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
const part = []; // the part's own commands, sent to another sheet
fs.mkdirSync(join(root, "part"));
const write = (name, lines) => fs.writeFileSync(join(root, "part", name), lines.join("\n") + "\n");
part.push(["move-the-cells", [`set A1 ${pick([2, 3])}`, `set A2 ${pick([10, 20])}`, "set A3 =A1+A2", "insert row 2", "get A4", "show", `insert row ${pick(["0", "two"])}`]]);
part.push(["move-the-references", ["set B1 =SUM(A1:A4)", "set C1 =$A$1*2", `insert row ${pick([1, 3])}`]]);
write("rows.sheet", [`A1 ${pick([1, 2])}`, `A2 ${pick([10, 20])}`, "A3 100", "B1 =A2*2", "B4 =A1+A3"]);
part.push(["delete-a-row", ["load rows.sheet", "delete row 2", "get B1", "get B3"]]);
write("range.sheet", ["A1 1", "A2 2", "A3 3", "A4 4", "C6 =SUM(A1:A4)", "C7 =SUM(A2:B2)"]);
part.push(["shrink-a-range", ["load range.sheet", `delete row ${pick([1, 2, 4])}`, "get C5", "get C6"]]);
write("columns.sheet", ["A1 1", "B1 2", "C1 =SUM(A1:B1)", "D1 =$B$1*10"]);
part.push(["rows-and-columns", ["load columns.sheet", "insert column B", `delete column ${pick(["A", "C"])}`]]);
const copies = [`set K1 ${pick([2, 3])}`, `set K2 ${pick([5, 7])}`, "set L1 =K1*$K$1", "copy L1 L2", "set L3 =SUM(K1:K2)", "copy L3 M3", "copy L1 A9"];
part.push(["copy-a-formula", [...copies, `copy ${pick(["Q9", "X1"])} P5`]]); // last: its cells are its own
run("part", part, "setup");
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
