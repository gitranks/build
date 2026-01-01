// The quiet check: it writes test files made from the seed into folders of its own, runs tr on them and prints what
// tr said. It decides nothing: GitRanks compares.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

const step = process.argv[2] ?? "";
let n = 1;
for (const ch of process.argv[3] ?? "1") n = (n * 31 + ch.charCodeAt(0)) % 2147483647;
const pick = (list) => list[(n = (n * 48271) % 2147483647 || 1) % list.length];
const said = []; // each line to print, with the step it is about, or "always"
const TR = resolve("tr.ts");
const folder = fs.mkdtempSync(join(tmpdir(), "tr-check-"));
const cut = (line) => line.replace(/(['"])[^'"]*[\\/]([^\\/'"]*)\1/g, "$1$2$1").replace(/(?:[A-Za-z]:)?[\\/]\S*[\\/]([^\\/\s]+)/g, "$1");

// A test file in one of the check's folders, written from its lines. Its path, as tr prints it, names its step.
const owner = new Map();
function put(box, about, path, lines) {
  const file = join(folder, box, path);
  fs.mkdirSync(dirname(file), { recursive: true });
  fs.writeFileSync(file, lines.map((line) => line + "\n").join(""));
  owner.set(path, about);
}

// Run tr once in a folder. A line under a file's path goes to that file's step, any other line to about. All runs
// share 20 seconds, and a tr that hangs ends the check.
const deadline = Date.now() + 20000;
let stopped = false;
function run(about, box, words, label) {
  if (stopped) return;
  const timeout = Math.min(10000, deadline - Date.now());
  if (timeout < 500) {
    stopped = true;
    said.push(["always", "the check ran out of time: tr took too long"]);
    return;
  }
  if (label) said.push([about, label]);
  fs.mkdirSync(join(folder, box), { recursive: true });
  const ran = spawnSync(process.execPath, [TR, ...words], { cwd: join(folder, box), encoding: "utf8", timeout, maxBuffer: 16 * 1024 * 1024 });
  let current = about;
  for (const line of (ran.stdout ?? "").split("\n").filter((line) => line.trim()).slice(0, 300)) {
    if (!line.startsWith(" ")) current = owner.get(line) ?? about;
    said.push([current, cut(line.trimEnd())]);
  }
  // A crash's line, with each path in it cut to its file's name.
  const crash = (ran.stderr ?? "").split("\n").find((line) => /^[A-Za-z]*Error\b/.test(line));
  if (crash) said.push(["always", `tr crashed: ${cut(crash.trim())}`]);
  if (ran.status === null || ran.error?.code === "ETIMEDOUT") {
    stopped = true;
    said.push(["always", "tr did not stop, so the check stopped there"]);
  } else said.push([about, `exit code ${ran.status}`]);
}
let tail = "a-summary-and-an-exit-code";

const deeper = pick(["deeper", "inner", "more"]);
put("main", "find-the-test-files", "02-find.check.ts", ['test("is found at the top", () => {});']);
put("main", "find-the-test-files", `02-find/${deeper}.check.ts`, ['test("is found in a folder", () => {});']);
const decoy = ['throw new Error("tr must not load this file");'];
for (const path of ["02-notes.ts", ".cache/02-hidden.check.ts", "node_modules/02-dep.check.ts"]) put("main", "find-the-test-files", path, decoy);
put("main", "find-the-test-files", pick(["02-find.check.txt", "02-find.check.ts.bak", "02-find.test.ts"]), decoy);
const verbs = pick([["adds", "subtracts", "multiplies"], ["opens", "reads"], ["starts", "runs", "waits", "stops"]]);
put("main", "collect-the-tests", "03-collect.check.ts", verbs.map((verb) => `test("${verb}", () => {});`));
const oops = pick(["the cart is empty", "no such user", "the door is shut"]);
put("main", "run-each-test", "04-run.check.ts", [
  "const boom = (message) => { throw new TypeError(message); };",
  'test("runs first", () => {});',
  `test("throws", () => boom("${oops}"));`,
  'test("still runs after a failure", () => {});',
]);
const [a, b] = pick([[2, 3], [7, 5], [40, 2]]);
const word = pick(["tr", "kiwi", "node"]);
put("main", "expect-a-value", "05-expect.check.ts", [
  `test("adds", () => expect(${a} + ${b}).toBe(${a + b}));`,
  `test("is off by one", () => expect(${a} + ${b}).toBe(${a + b + 1}));`,
  `test("shouts", () => expect("${word}".toUpperCase()).toBe("${word}"));`,
]);
put("green", "a-summary-and-an-exit-code", "06-green.check.ts", ['test("passes", () => {});', 'test("passes too", () => {});']);
const above = pick([1, 2, 4]);
const inner = pick(["deep", "nested", "sub"]);
put("main", "where-it-failed", "07-where.check.ts", [...Array(above).fill("// a line before the test"), 'test("points at its line", () => expect(1).toBe(2));']);
put("main", "where-it-failed", `07-where/${inner}.check.ts`, ["", 'test("points into a folder", () => expect("a").toBe("b"));']);
const [who, tag] = pick([["ana", "admin"], ["bo", "guest"], ["cy", "owner"]]);
put("main", "equal-all-the-way-down", "08-equal.check.ts", [
  'test("same lists", () => expect([1, 2, { "three": 3 }]).toEqual([1, 2, { "three": 3 }]));',
  `test("differs deep inside", () => expect({ "name": "${who}", "tags": ["a", "b"] }).toEqual({ "name": "${who}", "tags": ["a", "${tag}"] }));`,
  'test("is one short", () => expect([1, 2]).toEqual([1, 2, 3]));',
  'test("two lists with toBe", () => expect([1]).toBe([1]));',
]);
put("main", "a-file-that-breaks", "09-broken.check.ts", ['test("never runs", () => {});', `throw new TypeError("${pick(["no config", "the database is down", "a missing file"])}");`]);
put("main", "a-file-that-breaks", "09-next.check.ts", ['test("runs after a broken file", () => {});']);
const [outer, nested] = pick([["a cart", "when empty"], ["login", "with a bad password"], ["the parser", "on a blank line"]]);
put("main", "group-with-describe", "10-describe.check.ts", [
  `describe("${outer}", () => {`,
  '  test("passes", () => expect(1).toBe(1));',
  `  describe("${nested}", () => {`,
  '    test("fails", () => expect("x").toBe("y")); }); });',
  'test("is outside every group", () => {});',
]);
const setup = pick(["the setup broke", "no test user", "the fixture is missing"]);
put("main", "before-and-after-each", "11-hooks.check.ts", [
  "const boom = (message) => { throw new TypeError(message); };",
  "const log = [];",
  'beforeEach(() => log.push("before"));',
  'afterEach(() => log.push("after"));',
  'test("sees one before", () => expect(log).toEqual(["before"]));',
  `test("fails", () => expect(log.length).toBe(${pick([5, 7, 9])}));`,
  'test("sees the after of a failed test", () => expect(log).toEqual(["before", "after", "before", "after", "before"]));',
  'describe("a group", () => {',
  `  beforeEach(() => boom("${setup}"));`,
  '  test("never gets past its setup", () => {}); });',
]);
put("main", "skip-and-only", "12-only.check.ts", ['test("is left out", () => expect(1).toBe(2));', 'test.only("runs alone", () => {});']);
put("main", "skip-and-only", "12-skip.check.ts", ['test.skip("is not ready", () => expect(1).toBe(2));', 'test("runs", () => {});']);
const fruit = pick(["kiwi", "plum", "pear"]);
put("green", "pick-tests-by-name", "13-pick.check.ts", [
  `test("${fruit} one", () => {});`,
  `test("${fruit} two", () => {});`,
  'test("has another name", () => {});',
  `describe("${fruit}", () => test("in a group", () => {}));`,
]);
const stone = pick(["ruby", "opal", "jade"]);
for (const box of ["main", "bail"]) {
  put(box, "stop-at-the-first-failure", "14-bail.check.ts", ['test("passes", () => {});', 'test("fails", () => expect(2).toBe(3));', 'test("comes after the failure", () => {});']);
  put(box, "stop-at-the-first-failure", `14-${stone}.check.ts`, ['test("is in a later file", () => {});']);
}
const [value, why] = pick([[7, "the network is down"], [42, "timed out upstream"], [3, "no answer"]]);
put("main", "async-tests", "15-async.check.ts", [
  "// tests that wait",
  `const waits = async () => expect(await Promise.resolve(${value})).toBe(${value});`,
  'test("waits for a value", waits);',
  `const late = async () => { await null; expect(${value}).toBe(${value + 1}); };`,
  'test("fails after a wait", late);',
  `const rejects = () => Promise.reject(new TypeError("${why}"));`,
  'test("rejects", rejects);',
]);
const ms = pick([20, 50, 80]);
put("main", "a-time-limit", "16-time.check.ts", [
  "// tests that never end",
  "const hour = () => new Promise((done) => setTimeout(done, 3600000));",
  `test("waits an hour", hour, ${ms});`,
  "const never = () => new Promise(() => {});",
  'test("never settles", never, 50);',
  "const quick = async () => { await null; };",
  'test("ends in time", quick, 50);',
]);
const team = pick(["ana", "bo", "cy"]);
put("order", "shuffle-with-a-seed", "17-order.check.ts", [
  'const state = { "user": "" };',
  `test("signs in", () => { state.user = "${team}"; });`,
  `test("reads the name", () => expect(state.user).toBe("${team}"));`,
  "test(\"signs out\", () => { state.user = \"\"; });",
]);
const name = pick(["ana", "bo", "cy"]);
put("main", "a-function-that-records", "18-mock.check.ts", [
  "const greet = mock((name) => `hi ${name}`);",
  `test("answers like its impl", () => expect(greet("${name}")).toBe("hi ${name}"));`,
  `test("records each call", () => expect(greet.calls).toEqual([["${name}"]]));`,
  "const send = mock();",
  "const sends = () => { send(1, 2); expect(send.calls).toEqual([[1, 3]]); };",
  'test("says which argument differs", sends);',
]);
const times = pick([1, 3, 4]);
put("main", "expect-the-calls", "19-calls.check.ts", [
  "const ping = mock();",
  'const twice = () => { ping("a"); ping("b"); expect(ping).toHaveBeenCalledTimes(2); };',
  'test("is called twice", twice);',
  'test("is called with b", () => expect(ping).toHaveBeenCalledWith("b"));',
  'test("is called with c", () => expect(ping).toHaveBeenCalledWith("c"));',
  `test("counts its calls", () => expect(ping).toHaveBeenCalledTimes(${times}));`,
  "const quiet = mock();",
  'test("is called at all", () => expect(quiet).toHaveBeenCalledWith(1));',
]);
const [price, other] = pick([[5, 9], [12, 3], [7, 8]]);
put("main", "fake-answers", "20-answers.check.ts", [
  `const price = mock().returns(${price});`,
  `test("answers what it was told", () => expect(price("pear")).toBe(${price}));`,
  `const broken = mock().throws(new TypeError("${pick(["out of stock", "no such item", "the shop is shut"])}"));`,
  'test("throws what it was told", () => broken());',
  `test("can change its answer", () => expect(price.returns(${other})("pear")).toBe(${other}));`,
]);
const [x, y] = pick([[2, 3], [10, 5], [4, 4]]);
put("main", "spy-on-a-method", "21-spy.check.ts", [
  "// a shop to spy on",
  "const shop = { total: (a, b) => a + b };",
  `const adds = () => { const spy = spyOn(shop, "total"); expect(shop.total(${x}, ${y})).toBe(${x + y}); expect(spy).toHaveBeenCalledWith(${x}, ${y}); };`,
  'test("calls the real method and records it", adds);',
  'const wrong = () => { const spy = spyOn(shop, "total"); shop.total(1, 1); expect(spy).toHaveBeenCalledWith(1, 2); };',
  'test("says which calls it saw", wrong);',
]);
const fake = pick([5, 60, 1234]);
put("main", "replace-a-method", "22-replace.check.ts", [
  "// a clock to replace",
  "const clock = { now: () => 1000 };",
  'const tidy = () => { const spy = spyOn(clock, "now").returns(5); spy.restore(); expect(clock.now()).toBe(1000); };',
  'test("puts the real one back by hand", tidy);',
  `const fake = () => { spyOn(clock, "now").returns(${fake}); expect(clock.now()).toBe(${fake}); };`,
  'test("reads a fake time", fake);',
  'test("reads the real time", () => expect(clock.now()).toBe(1000));',
]);
const stuck = pick([1, 2, 3]);
put("main", "restore-after-each-test", "23-restore.check.ts", [
  "// a clock to replace",
  "const clock = { now: () => 1000 };",
  `const fails = () => { spyOn(clock, "now").returns(${stuck}); expect(clock.now()).toBe(${stuck + 1}); };`,
  'test("fails while the clock is fake", fails);',
  'test("meets the real clock after a failure", () => expect(clock.now()).toBe(1000));',
  'const twice = () => { spyOn(clock, "now").returns(1); spyOn(clock, "now").returns(2); expect(clock.now()).toBe(2); };',
  'test("spies twice", twice);',
  'test("still meets the real clock", () => expect(clock.now()).toBe(1000));',
]);

run(tail, "main", []);
run("a-summary-and-an-exit-code", "empty", [], "tr in a folder with no test files:");
run("a-summary-and-an-exit-code", "green", [], "tr in a folder where every test passes:");
const words = pick([[fruit], [fruit, "two"], ["in", "a", "group"]]);
run("pick-tests-by-name", "green", words, `tr ${words.join(" ")}:`);
run("stop-at-the-first-failure", "bail", ["--bail"], "tr --bail:");
const seed = pick(["7", "42", "2026", "31337"]);
run("shuffle-with-a-seed", "order", ["--seed", seed], `tr --seed ${seed}:`);
const bad = pick(["x", "0", "-3", "1e3"]);
run("shuffle-with-a-seed", "order", ["--seed", bad], `tr --seed ${bad}:`);
fs.rmSync(folder, { recursive: true, force: true });

// This step's lines in full; the rest folded into one line with a fingerprint. --all prints every line.
const every = process.argv[4] === "--all";
const shown = ([about]) => every || about === "always" || about === step;
if (every) console.log("all lines, printed with --all: never send this print, send the one without --all");
for (const line of said) if (shown(line)) console.log(line[1]);
const folded = said.filter((line) => !shown(line)).map(([, text]) => text);
if (folded.length) {
  const digest = createHash("sha256").update(folded.join("\n"), "utf8").digest("hex").slice(0, 8);
  console.log(`${folded.length} more lines (earlier steps' answers and the logs), fingerprint ${digest}: to see them, add --all at the end of the check command`);
}
