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

// The other steps share one run, each command beside its one-line answer. A loop shows its first command's answers,
// as their first words with how many in a row.
const groups = [];
const secs = (ms) => `${ms / 1000}`;

alone("what-you-will-build", []);
alone("read-commands", ["help", "", pick(["fly", "hello", "throttle"]) + " away", "exit", "help"]);
const first = pick([2500, 1250, 750]);
const second = pick([3000, 10000, 1]);
groups.push(["a-fake-clock", ["time", `wait ${secs(first)}`, `wait ${secs(second)}`, "time", `wait ${pick(["-1", "soon", "2.5555", "1,5"])}`, "wait"]]);
const clock = first + second;
const [k1, k2] = pick([["alice", "bob"], ["ana", "ben"], ["ivy", "kai"]]);
const into = pick([0, 2500, 6000]);
groups.push(["count-in-a-window", [`wait ${secs(10000 - (clock % 10000) + into)}`, `hit ${k1}`, `hit ${k1}`, `hit ${k1}`, `hit ${k2}`, `hit ${k2}`, `hit ${k2}`, `wait ${secs(10000 - into)}`, `hit ${k2}`, "hit"]]);
const [k3, k4] = pick([["carol", "dan"], ["cy", "dee"], ["max", "mia"]]);
groups.push(["a-window-for-each-key", ["reset", `hit ${k3}`, `hit ${k3}`, `hit ${k3}`, `hit ${k4}`, `hit ${k3}`, `hit ${k3}`, `hit ${k3}`, "reset", `hit ${k3}`]]);
const k5 = pick(["erin", "eli", "zoe"]);
const late = pick(["9", "9.5", "9.9"]);
const soon = pick(["0.2", "0.5", "1"]);
groups.push(["hit-many-at-once", ["reset", `wait ${late}`, `hits ${k5} 5`, `wait ${soon}`, `hits ${k5} 5`, `hits ${k5} 3`, `hits ${k5} ${pick(["0", "lots", "1001"])}`, `hits ${k5}`]]);
const k6 = pick(["fay", "finn", "gus"]);
groups.push(["a-sliding-log", ["reset", "use log", `use ${pick(["tree", "slow", "LOG"])}`, `wait ${late}`, `hits ${k6} 5`, `wait ${soon}`, `hits ${k6} 5`, `hit ${k6}`]]);
const k7 = pick(["hal", "hope", "ida"]);
const loop = { loop: [`hit ${k7}`, `wait ${pick(["1", "1.5"])}`], times: 12 };
groups.push(["denied-spends-nothing", ["reset", "use log", loop, `hit ${k7}`, "use fixed", `hits ${k7}2 7`, `hit ${k7}2`]]);
const k8 = pick(["jay", "jo", "kim"]);
const at = pick([1500, 3000, 7250]);
groups.push(["when-to-try-again", ["reset", "use fixed", `wait ${secs(at)}`, `hits ${k8} 5`, `hit ${k8}`, `wait ${secs(10000 - at)}`, `hit ${k8}`]]);
groups.push(["when-to-try-again", ["use log", `hit ${k8}2`, "wait 2", `hits ${k8}2 4`, `hit ${k8}2`, `wait ${pick(["7.999", "8"])}`, `hit ${k8}2`]]);
const k9 = pick(["lee", "liv", "mo"]);
const half = pick([5000, 7500, 9000]);
groups.push(["a-sliding-counter", ["reset", "use sliding", `wait ${secs(half)}`, `hits ${k9} 4`, `wait ${secs(12000 - half)}`, `hit ${k9}`, `hits ${k9} 2`, `hit ${k9}`, `wait ${pick(["3", "6.5", "9"])}`, `hit ${k9}`]]);
groups.push(["a-sliding-counter", [`hits ${k9}2 5`, `hit ${k9}2`, `wait ${pick(["25", "30", "41"])}`, `hit ${k9}2`]]);
const k10 = pick(["ned", "nia", "oz"]);
groups.push(["a-token-bucket", ["reset", "use bucket", `hits ${k10} 5`, `hit ${k10}`, `wait ${pick(["0.5", "1", "1.5"])}`, `hit ${k10}`, "wait 2", `hit ${k10}`, "wait 60", `hit ${k10}`, `hits ${k10} 6`]]);
const k11 = pick(["pat", "pia", "quin"]);
groups.push(["a-leaky-bucket", ["reset", "use leaky", `hits ${k11} 3`, `hit ${k11}`, `hit ${k11}`, `hit ${k11}`, `wait ${pick(["1", "2", "3.5"])}`, `hit ${k11}`, "wait 20", `hit ${k11}`]]);
const [k12, k13] = pick([["ray", "rex"], ["sam", "sky"], ["tom", "tia"]]);
groups.push(["a-limit-for-each-plan", ["reset", "use fixed", `plan ${k12} pro`, `hits ${k12} 25`, `hits ${k13} 7`, `plan ${k12} ${pick(["gold", "PRO", "free!"])}`, `plan ${k12}`, "use bucket", "wait 10", `hits ${k12} 22`, `plan ${k12} free`, `hit ${k12}`]]);
const k14 = pick(["uma", "val", "wes"]);
groups.push(["forget-idle-keys", ["reset", "use fixed", `hits ${k14} 2`, "use log", `hits ${k14}2 2`, "use bucket", `hit ${k14}3`, "keys", `wait ${pick(["2", "5", "9.999"])}`, "keys", "wait 10", "keys"]]);
const k15 = pick(["xia", "yan", "zed"]);
groups.push(["weigh-each-request", ["reset", "use fixed", `hit ${k15} 3`, `hit ${k15} 3`, `hit ${k15} 2`, `hit ${k15} ${pick(["6", "9", "50"])}`, `hit ${k15} ${pick(["0", "x", "2.5"])}`, "use log", `hit ${k15}2 4`, `hit ${k15}2 2`, "use bucket", `hit ${k15}3 5`]]);
groups.push(["compare-the-algorithms", ["reset", "wait 3", "compare", `compare ${pick(["5@9 3@14 5@19.5", "10@0 10@5", "3@2.5 3@12.5"])}`, `compare ${pick(["5@2 5@1", "x", "10@-1"])}`, "keys", "time"]]);
const s1 = pick(["sara", "seth", "sol"]);
groups.push(["two-servers", ["reset", `on a hits ${s1} 5`, `on b hits ${s1} 5`, `on a hit ${s1}`, `on b hit ${s1}`, `hits ${s1} 5`, `on ${pick(["c", "A", "ab"])} hit ${s1}`, `on a ${pick(["use log", "wait 1", "keys"])}`]]);
const s2 = pick(["tara", "ted", "tess"]);
groups.push(["one-shared-store", ["reset", "store", `on a hits ${s2} 3`, `on b hits ${s2} 3`, "store", `on b hit ${s2}2`, "store", `on a hit ${s2}2`]]);
const s3 = pick(["una", "uri", "ula"]);
const ahead = pick(["3", "4"]);
groups.push(["one-atomic-step", ["reset", `on a hits ${s3} ${ahead}`, `race ${s3}`, `race ${s3}`, `on a hit ${s3}`, `race ${s3}2`, `race ${s3}2`]]);
const s4 = pick(["vic", "vera", "vin"]);
const most = pick([5000, 9999]);
groups.push(["counts-that-expire", ["reset", `on a hits ${s4} 2`, `on b hit ${s4}2`, "store", `wait ${secs(most)}`, "store", `wait ${secs(10000 - most)}`, "store", `on a hit ${s4}`]]);
const s5 = pick(["wren", "will", "wynn"]);
groups.push(["the-store-is-down", ["reset", `on a hit ${s5}`, "store down", "store", `on a hit ${s5}`, "fail closed", `on b hits ${s5} 2`, `race ${s5}`, `fail ${pick(["shut", "maybe", "OPEN"])}`, "store up", `on a hit ${s5}`, `store ${pick(["sideways", "off"])}`, "fail open"]]);

// One run for every group, then each command beside its answer.
const sent = groups.flatMap(([, items]) => items.flatMap((item) => (typeof item === "string" ? [item] : Array(item.times).fill(item.loop).flat())));
const printed = start(sent);
if (printed) {
  const answers = printed.filter((line) => line !== READY);
  let i = 0;
  const next = () => answers[i++] ?? "(no answer)";
  for (const [about, items] of groups) {
    for (const item of items) {
      if (typeof item === "string") {
        said.push([about, `${item} -> ${next()}`]);
        continue;
      }
      const runs = [];
      for (let t = 0; t < item.times; t++) {
        for (const [j, answer] of item.loop.map(next).entries()) {
          const word = answer.split(",")[0];
          if (j > 0) continue;
          if (runs.length && runs.at(-1)[0] === word) runs.at(-1)[1] += 1;
          else runs.push([word, 1]);
        }
      }
      said.push([about, `${item.loop.join(", then ")}, ${item.times} times -> ${runs.map(([word, count]) => `${word} x${count}`).join(", ")}`]);
    }
  }
  if (answers.length > sent.length) {
    said.push(["always", `the limiter printed ${answers.length - sent.length} lines more than the commands it was sent: each answer is one line`]);
  }
}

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
