// The quiet check of a step: it starts jp a few times, each time with lines made from the seed, and prints what jp
// answered. It decides nothing: GitRanks compares the print with what it expects.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";

const step = process.argv[2] ?? "";
let n = 1;
for (const ch of process.argv[3] ?? "1") n = (n * 31 + ch.charCodeAt(0)) % 2147483647;
const pick = (list) => list[(n = (n * 48271) % 2147483647 || 1) % list.length];
const said = []; // each line to print, with the step it is about, or "always"

// A line as the print shows it: a character that does not show, such as a tab, as its code, and a long line cut.
function shown(line) {
  const text = [...line].map((ch) => (ch.charCodeAt(0) < 32 || (ch >= "\u007f" && ch <= "\u00a0") ? `<U+${ch.charCodeAt(0).toString(16).toUpperCase().padStart(4, "0")}>` : ch)).join("");
  return [...text].length > 100 ? `${[...text].slice(0, 60).join("")}... (${[...text].length} characters)` : text;
}

// What jp printed, 12 lines at most for each case: a jp that prints without end must not flood the check.
function keep(about, out) {
  const printed = out.split("\n").map((line) => line.replace(/[ \r]+$/, "")).filter((line) => line);
  const kept = printed.length > 12 ? 11 : 12;
  for (const line of printed.slice(0, kept)) said.push([about, shown(line)]);
  if (printed.length > kept) said.push([about, `and ${printed.length - kept} more lines`]);
}

// Start jp and send it lines. All the runs together get 20 seconds at most. A crash's line is kept, with each path in
// it cut to its file's name.
const deadline = Date.now() + 20000;
function start(lines) {
  const input = lines.map((line) => line + "\n").join("");
  const timeout = Math.max(1000, deadline - Date.now());
  const run = spawnSync(process.execPath, ["jp.ts"], { input, encoding: "utf8", timeout, maxBuffer: 64 * 1024 * 1024 });
  const crash = (run.stderr ?? "").split("\n").find((line) => /^[A-Za-z]*Error\b/.test(line));
  const cut = (line) => line.replace(/(['"])[^'"]*[\\/]([^\\/'"]*)\1/g, "$1$2$1").replace(/(?:[A-Za-z]:)?[\\/]\S*[\\/]([^\\/\s]+)/g, "$1");
  // One line at most on how jp ended, so the print stays within 15 lines.
  const end = [];
  if (run.status === null) end.push(["always", "jp did not stop when its input ended, so the check stopped there"]);
  else if (crash) end.push(["always", `jp crashed: ${shown(cut(crash.trim()))}`]);
  else if (run.status !== 0) end.push(["always", `jp stopped with code ${run.status}`]);
  return { out: run.stdout ?? "", end };
}

// Every case goes to one run of jp, one after another. After each case come an empty line, which ends a value still
// open, and help, whose last line marks where the next case's answers start.
const cases = [];
const session = (about, lines) => cases.push([about, lines]);
const MARK = "exit                  stop jp";

session("what-you-will-build", []);
session("read-lines", ["help", "", pick(["[1, 2]", "true", "hello"]), "exit", "help"]);
session("true-false-and-null", [pick(["true", "false", "null"]), pick(["True", "NULL", "yes"]), pick(["truex", "nulll", "falsey"])]);
session("read-from-a-place", [pick(["truex", "nulll", "falsey"]), `${pick(["true", "null"])} false`, pick(["null", "false"])]);
session("say-where-it-is-wrong", [pick(["truex", "nulll"]), pick(["True", "[1]", "hello"]), "true false"]);
session("skip-whitespace", [`  ${pick(["true", "null"])}   `, `\t${pick(["false", "null"])}`, pick(["\u00a0true", "true\u00a0"]), `null ${pick(["x", "true"])}`]);
const a = pick([7, 42, 1234]);
session("whole-numbers", [`${a}`, `-${pick([3, 50, 999])}`, pick(["007", "-01", "00"]), pick(["-", "+5", "12x"]), pick(["12345678901234567890", "-98765432109876543210"]), "-0"]);
session("fractions", [pick(["2.50", "0.1", "3.14159"]), "-0.0", pick(["1.", "1.x", "-1."]), pick([".5", "-.5"]), pick(["100.0", "0.0001", "12345678901234567.0"])]);
session("exponents", [pick(["1e3", "1E-7", "2.5e+20"]), pick(["1e", "1e+", "1ex"]), pick(["1e400", "-2e999"]), pick(["1e16", "1e-5", "6.02e23"])]);
const word = pick(["hello", "jp", "Ada"]);
session("strings", [`"${word}"`, `"${pick(["café", "кіт", "😀 ok"])}"`, '""', `"${pick(["no end", "half"])}`, `"a\t${word}"`]);
session("escapes", [`"say \\"${word}\\""`, `"one\\ntwo"`, `"a\\/b\\\\c"`, `"bad \\${pick(["x", "a", "0"])}"`]);
session("unicode-escapes", [`"caf\\u00${pick(["e9", "E9"])}"`, `"\\ud83d\\ude${pick(["00", "0d", "4b"])}"`, `"\\u12${pick(["g4", "\"", "z"])}"`, `"\\ud83d${pick(["", "x", "\\u0041"])}"`, `"\\ude00"`, `"\\u0001"`]);
session("arrays", [`[${a}, "${word}", true]`, "[ ]", `[[1, 2], [${pick(["3", "[]", "null"])}]]`, `[1, 2${pick([",", ", ,"])}]`, `[1 ${pick(["2", "true"])}]`, "["]);
session("objects", [`{"name": "${word}", "age": ${a}}`, "{}", `{"b": 1, "${pick(["2", "a", "10"])}": [true]}`, `{${pick(["name", "'name'", "1"])}: 1}`, '{"a" 1}', '{"a": 1,}']);
const key = pick(["a", "id", "name"]);
session("refuse-duplicate-keys", [`{"${key}": 1, "${key}": 2}`, `{"x": {"${key}": 1}, "y": {"${key}": 2}}`, `{"é": 1, "\\u00${pick(["e9", "E9"])}": 2}`]);
session("pretty-print", [`pretty {"name": "${word}", "langs": ["en", "${pick(["fr", "uk", "ja"])}"], "x": {}}`, `pretty ${pick(["[]", "42", '"one"'])}`]);
session("values-over-many-lines", ["[1,", `  ${a}]`, '{"a":', "  1,", `  "b" ${pick(["2", "true"])}}`, "[", "", pick(["true", "null"])]);
session("point-at-the-error", [`[1, 2,, ${a}]`, `{"text": "${"abcdefghij".repeat(pick([4, 5, 6]))}", "n": 1 2}`, `{"emoji": "😀", "${word}" ${a}}`]);
session("limit-the-depth", ["deep 100", "deep 101", `deep ${pick([5000, 100000, 1000000])}`, pick(["deep 0", "deep many"]), "9".repeat(pick([101, 150, 400]))]);
session("choose-the-parser", ["mode", "mode stack", `"${word}"`, `${a} ${pick(["x", "1"])}`, "[1]", `mode ${pick(["fast", "loop"])}`, "mode recursive", "[1]"]);
session("arrays-on-a-stack", ["mode stack", `[1, [${a}, "${word}"], []]`, `[1, 2${pick([",", " 3"])}]`, '{"a": 1}', `deep ${pick([101, 500, 5000])}`]);
session("objects-on-a-stack", ["mode stack", `{"${key}": [1, {"b": ${a}}], "c": {}}`, `{"${key}": 1, "${key}": 2}`, `{"${key}" 1}`, '{"a": 1,}']);
session("watch-the-stack", [`events ${pick(['"x"', "null", "[]"])}`, "mode recursive", `events {"${key}": [${a}, true]}`]);
const levels = pick([20000, 30000, 50000]);
session("write-without-recursion", ["mode stack", `pretty {"${key}": [1, {"b": []}]}`, `${"[".repeat(levels)}${a}${"]".repeat(levels)}`]);
session("a-limit-of-our-own", ["mode stack", "deep 100000", `deep ${pick([100001, 250000, 1000000])}`, "mode recursive", "deep 100000"]);

let help = []; // the lines help prints, taken off the end of each case's answers
let stop = false;
// exit stops jp, so its case has a run of its own. It starts with help, which gives the lines help prints.
const [[exitAbout, exitLines]] = cases.splice(1, 1); // the case of read-lines
said.push([exitAbout, `sent: ${exitLines.map(shown).join(" | ")}`]);
const first = start(exitLines);
keep(exitAbout, first.out);
said.push(...first.end);
stop = first.end.length > 0;
help = first.out.split("\n").slice(0, first.out.split("\n").indexOf(MARK) + 1);
const run = stop ? { out: "", end: [] } : start(cases.flatMap(([, lines]) => [...lines, "", "help"]));
const answers = run.out.split("\n");
for (const [about, lines] of cases) {
  said.push([about, `sent: ${lines.map(shown).join(" | ") || "nothing"}`]);
  const at = answers.indexOf(MARK);
  const part = answers.splice(0, at < 0 ? answers.length : at + 1);
  const helped = help.length > 0 && part.slice(-help.length).join("\n") === help.join("\n");
  keep(about, (helped ? part.slice(0, -help.length) : part).join("\n"));
}
said.push(...run.end);
// A \u code on a sent line is shown as \u+ and its four hex digits: copied into a message, \u00e9 could turn into é.
for (const line of said) if (line[1].startsWith("sent: ")) line[1] = line[1].replace(/\\u(?=[0-9a-fA-F]{4})/g, "\\u+");
// Ten or more of one character in a row, such as [[[[ or 9999, is shown as the character, × and how many: a long run
// is easy to miscount when the print is copied.
for (const line of said) line[1] = line[1].replace(/(\S)\1{9,}/gu, (run, ch) => `${ch}×${[...run].length}`);

// What this step adds is printed whole. Every other line goes into one line with a fingerprint (a hash), so the
// print stays short. With --all, every line is printed, after a first line that says this print is only to look at.
const every = process.argv[4] === "--all";
const show = ([about]) => every || about === "always" || about === step;
if (every) console.log("all lines, printed with --all: never send this print, send the one without --all");
for (const line of said) if (show(line)) console.log(line[1]);
const other = said.filter((line) => !show(line)).map(([, text]) => text);
if (other.length) {
  const digest = createHash("sha256").update(other.join("\n"), "utf8").digest("hex").slice(0, 8);
  console.log(`${other.length} more lines (earlier steps' answers and the logs), fingerprint ${digest}: to see them, add --all at the end of the check command`);
}
