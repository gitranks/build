// The quiet check: it runs mygit commands made from the seed, in a folder of its own, and prints what mygit said.
// It decides nothing: GitRanks compares.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { inflateSync } from "node:zlib";

const [step = "", seed = "1", flag, folder] = process.argv.slice(2);
// A crash's first line, with no path of the machine in it.
const places = [resolve("."), tmpdir()].flatMap((place) => [place, fs.realpathSync(place)]);
const forms = places.flatMap((place) => [pathToFileURL(place).href, place, place.replaceAll("\\", "/")]);
const cut = (error) => forms.reduce((text, form) => text.split(form).join(""), String(error).split("\n")[0]).replace(/(?:[A-Za-z]:)?[\\/]\S*[\\/]/g, "");
if (flag !== "--run") {
  // A second copy, started with --run, runs mygit and writes what it said in a file. This one waits 20 s at most.
  const dir = fs.mkdtempSync(join(tmpdir(), "mygit-check-"));
  const ran = spawnSync(process.execPath, ["--no-warnings", fileURLToPath(import.meta.url), step, seed, "--run", dir], { stdio: "ignore", timeout: 20000 });
  const file = join(dir, "said");
  const said = fs.existsSync(file) ? fs.readFileSync(file, "utf8").split("\n").filter((line) => line).map((line) => JSON.parse(line)) : [];
  if (ran.error?.code === "ETIMEDOUT" || ran.signal) said.push(["always", "mygit did not stop, so the check stopped there"]);
  else if (ran.status !== 0) said.push(["always", "the check could not finish: run mygit by hand to see why"]);
  try {
    fs.rmSync(dir, { recursive: true, force: true });
  } catch {}
  const shown = ([about]) => flag === "--all" || about === "always" || about === step;
  if (flag === "--all") console.log("all lines, printed with --all: never send this print, send the one without --all");
  for (const line of said.filter(shown)) console.log(line[1]);
  const folded = said.filter((line) => !shown(line)).map((line) => line[1]);
  const digest = createHash("sha256").update(folded.join("\n")).digest("hex").slice(0, 8);
  if (folded.length) console.log(`${folded.length} more lines (earlier steps' answers and the logs), fingerprint ${digest}: to see them, add --all at the end of the check command`);
  process.exit(0);
}

let n = 1;
for (const ch of seed) n = (n * 31 + ch.charCodeAt(0)) % 2147483647;
const pick = (list) => list[(n = (n * 48271) % 2147483647 || 1) % list.length];
const MYGIT = pathToFileURL(resolve("mygit.ts")).href;
const { exit, stdout, stderr } = process;
const [write, writeError] = [stdout.write, stderr.write];
const who = pick(["Ada", "Grace", "Alan"]);
Object.assign(process.env, { GIT_AUTHOR_NAME: who, GIT_AUTHOR_EMAIL: `${who.toLowerCase()}@example.com` });
let at = join(folder, "repo");
let runs = 0;
let about = "";
fs.mkdirSync(at);
const say = (to, text) => fs.appendFileSync(join(folder, "said"), `${JSON.stringify([to, text])}\n`);
const tell = (text) => say(about, text);
const put = (path, lines) => fs.writeFileSync(join(at, path), lines.map((line) => `${line}\n`).join(""));
const read = (path) => fs.readFileSync(join(at, path));
const show = (path) => (fs.existsSync(join(at, path)) ? read(path).toString().split("\n").filter((line) => line).forEach(tell) : tell(`${path} is not there`));
const list = (path) => fs.readdirSync(join(at, path), { withFileTypes: true }).flatMap((e) => [path + e.name, ...(e.isDirectory() ? list(`${path}${e.name}/`) : [])]).sort();
const files = () => `the folder holds: ${list("").filter((path) => !path.startsWith(".mygit/") && fs.statSync(join(at, path)).isFile()).join(", ")}`;

// Run mygit as `node mygit.ts <words>` would, in this process: a fresh copy of the file, its prints and exit caught.
// Each command is a minute after the one before, so each commit has a time of its own.
async function run(to, ...words) {
  const out = [];
  let code = 0;
  process.chdir(at);
  process.argv = ["node", "mygit.ts", ...words];
  process.env.GIT_AUTHOR_DATE = `${1767225600 + 60 * ++runs} +0000`;
  // The first exit ends the run, as it ends the program; anything after it is dropped.
  let exited;
  stdout.write = stderr.write = (chunk) => (exited === undefined && out.push(String(chunk)), true);
  process.exit = (status = 0) => {
    exited ??= status;
    throw { status: exited };
  };
  try {
    await import(`${MYGIT}?${runs}`);
    code = exited ?? process.exitCode ?? 0;
  } catch (error) {
    code = exited ?? error?.status ?? `crashed: ${cut(error)}`;
  }
  Object.assign(process, { exit, exitCode: 0 });
  [stdout.write, stderr.write] = [write, writeError];
  const lines = out.join("").split("\n").filter((line) => line.trim());
  if (to === "setup" && code === 0) return lines;
  const where = typeof code === "string" ? "always" : to;
  say(where, ["$ mygit", ...words.map((word) => (word.includes(" ") ? `"${word}"` : word))].join(" "));
  for (const line of lines.slice(0, 30)) say(where, line.trimEnd());
  if (where === "always") throw say(where, `mygit ${code}`) ?? "crashed";
  if (code) say(where, `exit code ${code}`);
  return lines;
}
const go = (...words) => run(about, ...words);
const quiet = (...words) => run("setup", ...words);
const commit = async (message) => (await quiet("add", "."), quiet("commit", "-m", message));
// A file, a branch that changes it, then main's own change.
async function fork(file, start, name, theirs, ours) {
  put(file, start);
  await commit(`start ${file}`);
  for (const words of [["branch", name], ["checkout", name]]) await quiet(...words);
  put(file, theirs);
  await commit(`${file} on ${name}`);
  await quiet("checkout", "main");
  put(file, ours);
  await commit(`${file} on main`);
}

try {

  // The merge part uses a repository of its own: main and a branch, a commit on each.
  at = join(folder, "merge");
  fs.mkdirSync(at);
  await quiet("init");
  const [first, feature] = [pick(["buy milk", "call Sam", "fix the door"]), pick(["ideas", "draft", "travel"])];
  put("notes.txt", [first]);
  await commit("start");
  const [tree = "none"] = await quiet("write-tree");
  const [lone = "none"] = await quiet("commit-tree", tree, "-m", "a commit with no parent");
  for (const words of [["branch", feature], ["checkout", feature]]) await quiet(...words);
  put(`${feature}.txt`, [feature]);
  await commit(`start ${feature}`);
  await quiet("checkout", "main");
  put("hello.txt", ["hello"]);
  await commit("say hello");

  about = "find-the-merge-base";
  for (const pair of [["main", feature], [feature, "main"], ["main", lone]]) await go("merge-base", ...pair);

  about = "fast-forward";
  for (const words of [["branch", "fix"], ["checkout", "fix"]]) await quiet(...words);
  put("notes.txt", [first, "fixed"]);
  await commit("fix the notes");
  await quiet("checkout", "main");
  for (let i = 0; i < 2; i++) await go("merge", "fix");
  tell(`main and fix name one commit: ${read(".mygit/refs/heads/main").equals(read(".mygit/refs/heads/fix")) ? "yes" : "no"}`);
  show("notes.txt");

  about = "merge-two-trees";
  await go("merge", feature);
  await go("cat-file", "-p", "HEAD");
  tell(files());

  about = "mark-the-conflicts";
  const [color, left] = [pick(["red", "green", "blue"]), pick(["left", "theirs", "other"])];
  await fork("color.txt", ["white"], left, [color], ["black"]);
  await go("merge", left);
  show("color.txt");
  await go("commit", "-m", `merge ${left}`);
  put("color.txt", [`${color} and black`]);
  await quiet("add", "color.txt");
  await go("commit", "-m", `merge ${left}`);

  about = "merge-line-by-line";
  const top = pick(["top", "upper", "first"]);
  await fork("list.txt", ["one", "two", "three"], top, ["ONE", "two", `three on ${top}`], ["one", "two", "three on main"]);
  await go("merge", top);
  show("list.txt");

  about = "history-is-a-graph";
  at = join(folder, "graph");
  fs.mkdirSync(at);
  await quiet("init");
  put("a.txt", ["a"]);
  await commit("a on main");
  await quiet("branch", "side");
  for (const [file, name] of [["b", "side"], ["c", "main"], ["d", "side"], ["d", "main"]]) {
    await quiet("checkout", name);
    if (file === "d" && name === "main") await quiet("merge", "side");
    else put(`${file}.txt`, [file]), await commit(`${file} on ${name}`);
  }
  await go("log");
} catch (error) {
  if (error !== "crashed") say("always", `the check stopped: ${cut(error)}`);
}
exit(0);
