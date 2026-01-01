// The quiet check of a step: it starts tok, sends it commands made from the seed and prints what it answered to
// each one. tok reads no clock and no random number, so every run answers the same. It decides nothing: GitRanks
// compares the print with what it expects.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";

const step = process.argv[2] ?? "";
let n = 1;
for (const ch of process.argv[3] ?? "1") n = (n * 31 + ch.charCodeAt(0)) % 2147483647;
const pick = (list) => list[(n = (n * 48271) % 2147483647 || 1) % list.length];
const said = []; // each line to print, with the step it is about, or "always"
// A line with each path in it cut to its file's name: '/home/ada/tok/tok.ts' gives 'tok.ts'.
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

// Start tok, send it these lines, and give back what it printed. All the runs together get 20 seconds at most,
// and a tok that does not stop ends the check there.
const deadline = Date.now() + 20000;
let stopped = false;
function start(lines) {
  if (stopped) return null;
  const timeout = Math.min(10000, deadline - Date.now());
  if (timeout < 500) {
    stopped = true;
    said.push(["always", "the check ran out of time: tok took too long to answer"]);
    return null;
  }
  const input = lines.map((line) => line + "\n").join("");
  const run = spawnSync(process.execPath, ["tok.ts"], { input, encoding: "utf8", timeout, maxBuffer: 16 * 1024 * 1024 });
  const crash = (run.stderr ?? "").split("\n").find(isCrash);
  if (crash) said.push(["always", `tok crashed: ${cut(crash.trim())}`]);
  if (run.status === null || run.error?.code === "ETIMEDOUT") {
    stopped = true;
    said.push(["always", "tok did not stop when its input ended, so the check stopped there"]);
  } else if (run.status !== 0) said.push(["always", `tok stopped with code ${run.status}`]);
  return (run.stdout ?? "").split("\n").filter((line) => line.trim()).map((line) => line.trimEnd());
}

// One run for every step: each command answers one line, shown beside it. Then exit, and a help that must get
// no answer.
// An answer is cut at 300 characters.
const clip = (text) => ([...text].length > 300 ? `${[...text].slice(0, 300).join("")}...` : text);
function session(groups) {
  const sent = groups.flatMap(([, lines]) => lines);
  const printed = start([...sent, "exit", "help"]);
  if (!printed) return;
  const answers = printed.filter((line) => line !== "tok: ready. Type help for the commands.");
  groups.forEach(([about, lines], g) => {
    const first = groups.slice(0, g).reduce((sum, [, before]) => sum + before.length, 0);
    lines.forEach((line, i) => said.push([about, `${line} -> ${clip(answers[first + i] ?? "(no answer)")}`]));
  });
  if (answers.length > sent.length)
    said.push(["always", `tok printed ${answers.length - sent.length} lines more than the commands it was sent: each answer is one line`]);
}

const w = pick(["hello", "banana", "rattle"]);
const u = pick(["héllo", "naïve", "café"]);
const e = pick(["hi 😀", "ok 👍", "go 🚀"]);
const m = pick([20, 30, 40]);
const main = [["read-commands", [`${pick(["fly", "split", "count"])} away`]]];
main.push(["text-to-bytes", [`encode ${w}`, `encode ${u}`, `encode ${e}`, "encode"]]);
main.push(["bytes-back-to-text", [`decode ${[...Buffer.from(u)].join(" ")}`, `decode ${[...Buffer.from(e)].slice(0, -1).join(" ")}`, "decode 72 300", `decode ${w}`]]);
main.push(["count-the-pairs", [`pairs ${w} ${w}`, `pairs ${pick(["abab", "xyxyx", "lala"])}`, "pairs a"]]);
main.push(["break-ties-by-a-rule", [`pairs ${pick(["dcba", "zyxw", "onml"])}`, `pairs ${pick(["the cat", "a rat", "big ox"])}`, "pairs baba"]]);
main.push(["merge-the-top-pair", [`merge ${w} ${w}`, `merge ${pick(["aaaa", "abab", "lalala"])}`, "merge abc"]]);
main.push(["learn-many-merges", ["train text.txt 1000", "train text.txt 0", "train text.txt 1001", `train ${pick(["notes", "story", "book"])}.txt 5`, `train text.txt ${m}`]]);
main.push(["list-the-vocabulary", ["vocab"]]);
const said3 = pick(["the cat sat on the mat", "the rat ran to the hat", "the boat was red"]);
main.push(["encode-with-the-merges", [`encode ${said3}`, `encode ${pick(["zebra", "jumps", "quiz"])}`, "decode 256 257 258"]]);
main.push(["the-round-trip", [`roundtrip ${u}`, `roundtrip the ${e}`, "roundtrip"]]);
const file = ".gitranks/check.merges";
main.push(["save-and-load", [`save ${file}`, "load text.txt", `load ${pick(["old", "mine", "saved"])}.merges`, "save"]]);
main.push(["split-into-words", [`train text.txt ${m}`, `encode ${said3}`, `pairs a cat`]]);
main.push(["special-tokens", [`encode ${w}<|end|>${w}`, `train text.txt ${m}`, "vocab", `decode ${256 + m}`]]);
main.push(["count-the-tokens", [`count ${said3}`, `count ${u}`, "count <|end|>", "count"]]);
main.push(["smaller-vocabularies", ["train text.txt 50", `compare ${said3}`, `compare ${pick(["zebra", "jumps", "quiz"])}`]]);
const foreign = pick(["привіт світ", "γεια σου κόσμε", "こんにちは"]);
main.push(["numbers-and-other-languages", [`count the cat ${pick(["12345", "2026", "3.14159"])} ${foreign}`, "count strawberry", "count a <|end|> 42"]]);
main.push(["count-the-work", [`train text.txt ${m}`, "train text.txt 1000"]]);
main.push(["update-only-what-changed", [`train text.txt ${m}`, "train text.txt 1000"]]);
main.push(["race-the-two", [`race text.txt ${m}`, "race text.txt 0"]]);
main.push(["keep-a-heap", [`heap ${pick(["5 1 4", "3 9 2 7", "8 1 8"])}`, "heap 2 x"]]);
main.push(["pick-from-the-heap", [`race text.txt ${m}`, "race text.txt 1000"]]);
main.push(["encode-by-rank", [`race text.txt ${m}`, "race text.txt 1000", `encode ${said3}`]]);
session(main);
// A new tok reads back the merges the first one saved, and encodes the same text.
session([["save-and-load", [`load ${file}`, `encode ${said3}`]]]);

// What this step adds is printed whole. Every other line goes into one line with a fingerprint (a hash), so the
// print stays short. With --all, every line is printed, after a first line that says this print is only to look at.
const every = process.argv[4] === "--all";
const shown = said.filter(([about]) => every || about === "always" || about === step).map(([, text]) => text);
const other = said.filter(([about]) => !(every || about === "always" || about === step)).map(([, text]) => text);
if (every) console.log("all lines, printed with --all: never send this print, send the one without --all");
for (const text of shown) console.log(text);
if (other.length) {
  const digest = createHash("sha256").update(other.join("\n")).digest("hex").slice(0, 8);
  console.log(`${other.length} more lines (earlier steps' answers and the logs), fingerprint ${digest}: to see them, add --all at the end of the check command`);
}
