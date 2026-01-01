// The quiet check of a step: it starts rx, sends it commands made from the seed and prints what it answered to
// each one. rx reads no clock and no random number, so every run answers the same. It decides nothing: GitRanks
// compares the print with what it expects.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";

const step = process.argv[2] ?? "";
let n = 1;
for (const ch of process.argv[3] ?? "1") n = (n * 31 + ch.charCodeAt(0)) % 2147483647;
const pick = (list) => list[(n = (n * 48271) % 2147483647 || 1) % list.length];
const said = []; // each line to print, with the step it is about, or "always"
// A line with each path in it cut to its file's name: '/home/ada/rx/rx.ts' gives 'rx.ts'. No RegExp, as in rx.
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

// Start rx once, send it these lines, and give back what it printed. All the runs together get 20 seconds at most,
// and an rx that does not stop ends the check there.
const deadline = Date.now() + 20000;
let stopped = false;
function start(lines) {
  if (stopped) return null;
  const timeout = Math.min(10000, deadline - Date.now());
  if (timeout < 500) {
    stopped = true;
    said.push(["always", "the check ran out of time: rx took too long to answer"]);
    return null;
  }
  const input = lines.map((line) => line + "\n").join("");
  const run = spawnSync(process.execPath, ["rx.ts"], { input, encoding: "utf8", timeout, maxBuffer: 16 * 1024 * 1024 });
  // A crash's line, with each path in it cut to its file's name.
  const crash = (run.stderr ?? "").split("\n").find(isCrash);
  if (crash) said.push(["always", `rx crashed: ${cut(crash.trim())}`]);
  if (run.status === null || run.error?.code === "ETIMEDOUT") {
    stopped = true;
    said.push(["always", "rx did not stop when its input ended, so the check stopped there"]);
  } else if (run.status !== 0) said.push(["always", `rx stopped with code ${run.status}`]);
  return (run.stdout ?? "").split("\n").filter((line) => line.trim()).map((line) => line.trimEnd());
}

// A run whose every printed line is shown as it is, after the lines it was sent.
function alone(about, lines) {
  const printed = start(lines);
  if (!printed) return;
  said.push([about, `sent: ${lines.join(" | ") || "nothing"}`]);
  for (const line of printed.slice(0, 12)) said.push([about, line]);
}

// The other steps share one run: each command answers one line, shown beside it. A long command is shown cut short.
const groups = [];
const short = (line) => (line.length > 60 ? `${line.slice(0, 30)}... (${line.length} characters)` : line);

alone("what-you-will-build", []);
alone("read-commands", ["help", "", pick(["fly", "grep", "parse"]) + " away", "exit", "help"]);
const w = pick(["cat", "sun", "map"]);
groups.push(["match-a-literal", [`match ${w} ${w}s and more`, `match ${w} the ${w}`, `match ${w}s ${w}`, "match"]]);
groups.push(["read-the-pattern", [`tree ${w}`, `tree ${pick(["x", "7", "Q"])}`, "tree", `tree ${pick(["a b", "ab cd"])}`]]);
const [x, y] = pick([["a", "b"], ["n", "o"], ["s", "t"]]);
groups.push(["match-any-character", [`match ${x}.${y} ${x}${y}${y}`, `match ${x}.${y} ${x}😀${y}`, `match ... ${x}${y}`, `tree ${x}.${y}`]]);
const [a, b] = pick([["a", "b"], ["x", "y"], ["o", "k"]]);
groups.push(["zero-or-more", [`match ${a}*${b} ${a}${a}${a}${b}`, `match ${a}*${b} ${b}`, `match ${a}*${b} ${a}${a}`, `match .*${b} ${a}${b}${a}${b}${a}`, `tree ${a}${b}*`]]);
groups.push(["one-or-more-and-maybe", [`match ${a}+${b} ${b}`, `match ${a}+${b} ${a}${a}${b}`, `match colou?r ${pick(["color", "colour"])}`, `tree ${a}+${b}?`, `tree ${pick(["*", "+", "?"])}${a}`, `tree ${a}**`]]);
groups.push(["find-anywhere", [`find o+ ${pick(["foo bar", "a book", "hello moon"])}`, `match o+ ${pick(["foo", "too"])}`, `find ${w} con${w}`, `find z+ ${w}`, `find ${a}* ${b}${b}`]]);
groups.push(["anchor-the-ends", [`find ^${b} ${a}${b}`, `find ^${a} ${a}${b}`, `find ${b}$ ${a}${b}${b}`, `find ${a}$ ${a}${b}`, `tree ^${a}.*$`]]);
groups.push(["count-the-steps", [`steps ${w} ${w}`, `steps ${w} the ${w}`, `steps ${a}*${b} ${a.repeat(pick([3, 5, 8]))}${b}`, `steps z ${w}`]]);
const g = pick(["ab", "no", "la"]);
groups.push(["group-with-parentheses", [`tree (${g})+`, `find (${g})+ x${g}${g}${g[0]}`, `match (${a}.)*c ${a}1${a}2c`, `tree (${g}`, `tree ${g})`, `find (${a}*)* ${b}`]]);
const [p, q] = pick([["cat", "dog"], ["red", "blue"], ["tea", "milk"]]);
groups.push(["one-or-the-other", [`tree ${p}|${q}`, `find ${p}|${q} hot${q}`, `find gr(a|e)y ${pick(["grey", "gray"])}`, `tree ${a}|${b}*c`, `find (${a}|${a}${b})c ${a}${b}c`]]);
groups.push(["a-class-of-characters", [`find [aeiou]+ ${pick(["queue", "rhythm and blues", "beautiful"])}`, `find [^aeiou]+ ${pick(["strengths", "ouch", "aerial"])}`, `tree [${p}]`, `tree [^${a}${b}]x`, `tree [${a}${b}`]]);
groups.push(["ranges-in-a-class", [`find [0-9]+ ${w}${pick(["123", "2026", "7"])}`, `find [a-c]+ xx${pick(["abc", "cab", "bad"])}`, `tree [a-cx-z]`, `tree [${pick(["z-a", "9-0", "b-a"])}]`, "find [-a]+ x-a-"]]);
groups.push(["escapes-and-shorthands", [`find \\d+ room ${pick(["42", "7", "101"])}`, "find \\w+ ...hi_5!", "find a\\sb a b", "find 1\\.5 1x5 1.5", "tree [\\d.]", `tree \\${pick(["q", "k", "z"])}`, "tree a\\"]]);
groups.push(["capture-groups", [`groups (\\d+)-(\\d+) call ${pick(["555-0199", "12-34", "7-8"])} now`, `groups (${a})|(${b}) ${b}`, `groups (${a}+)(${b}*) ${a}${a}`, "groups x(y)? x", `groups (${a})${b}|${a}c ${a}c`, `groups ((${a})|${b})+ ${a}${b}`]]);
groups.push(["counted-repeats", [`find ${a}{2,3} ${a.repeat(pick([1, 4, 5]))}`, "find \\d{3} 12 345", `tree ${a}{2,}`, `tree ${a}{${pick(["3,1", ",2", "2"])}`, `find (${g}){2} ${g}${g}${g}`, `tree ${a}{101}`]]);
groups.push(["lazy-repeats", ["find <.*> <a><b>", "find <.*?> <a><b>", `tree ${a}+?`, `find ${a}{2,4}? ${a}${a}${a}${a}`, `find ${a}??${b} ${a}${b}`]]);
const many = pick([8, 9, 10]);
groups.push(["a-limit-on-steps", [many, many + 2, many + 4, 30].map((count) => `steps (a+)+b ${"a".repeat(count)}`)]);
groups.push(["a-limit-on-steps", [`steps a+b ${"a".repeat(30)}`, `find a*b ${"a".repeat(pick([100, 110]))}`, `find a* ${"a".repeat(130)}`, `find a*b ${"a".repeat(20000)}`]]);
groups.push(["compile-to-a-program", [`program ${w}`, "program ^a.$", `program (${a})(${b})`, `program [${a}${b}]\\d`]]);
groups.push(["split-into-two-ways", [`program ${a}|${b}`, `program ${p}|${q}|x`, `program (${a}|${b})c`]]);
groups.push(["loop-back", [`program ${a}*`, `program ${a}+${b}`, `program ${a}?`, `program ${a}{2,3}`, `program ${a}*?`, "program (a{100}){100}"]]);
groups.push(["follow-every-way", [`ways ${a}*${b}|c`, `ways ^${a}|${b}`, `ways (${a}|${b})*c`, `ways ${a}?${b}?`, `ways (${a}*)*`]]);
const race = [`race ${a}+ ${a}${a}${a}`, `race ${a}.*c|${b} ${a}${b}c`, `race (a+)+b ${"a".repeat(pick([20, 25, 30]))}`, `race x+ ${w}xx`];
groups.push(["race-the-two-engines", [...race, `race \\d+ ${w}${pick(["123", "2026"])}`, `race a*b ${"a".repeat(pick([300, 500]))}`, `race <.*?> <${a}><${b}>`]]);

// Send every group's commands in one run, then match each command with the line it was answered with.
const sent = groups.flatMap(([, lines]) => lines);
const printed = start(sent);
if (printed) {
  const answers = printed.filter((line) => line !== "rx: ready. Type help for the commands.");
  let i = 0;
  for (const [about, lines] of groups) for (const line of lines) said.push([about, `${short(line)} -> ${answers[i++] ?? "(no answer)"}`]);
  if (answers.length > sent.length) {
    said.push(["always", `rx printed ${answers.length - sent.length} lines more than the commands it was sent: each answer is one line`]);
  }
}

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
