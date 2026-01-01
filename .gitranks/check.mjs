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

try {
  about = "what-you-will-build";
  await go();
  await go(pick(["push", "pull", "clone"]));

  about = "make-a-repository";
  await go(pick(["status", "log", "add"]));
  await go("init");
  await go("init");
  tell(`.mygit holds: ${list(".mygit/").join(", ")}`);
  tell(`HEAD says: ${read(".mygit/HEAD").toString().trim()}`);

  about = "hash-a-file";
  const word = pick(["notes", "plan", "todo"]);
  const [first, second] = [pick(["buy milk", "call Sam", "fix the door"]), pick(["pay rent", "book a table", "walk"])];
  put(`${word}.txt`, [first, second]);
  put("copy.txt", [first, second]);
  put("hello.txt", ["hello"]);
  for (const file of [`${word}.txt`, "hello.txt", "copy.txt", "missing.txt"]) await go("hash-object", file);

  about = "store-an-object";
  const [blob = "none"] = await go("hash-object", "-w", `${word}.txt`);
  await go("hash-object", "-w", "copy.txt");
  const stored = list(".mygit/objects/").filter((path) => path.split("/").length === 4);
  tell(`.mygit/objects holds: ${stored.join(", ") || "nothing"}`);
  let data = Buffer.from("not zlib\0");
  try {
    data = inflateSync(read(stored[0]));
  } catch {}
  const [head, body] = [data.subarray(0, data.indexOf(0)), data.subarray(data.indexOf(0) + 1)];
  tell(`unzipped: "${head}", a zero byte, then ${body.equals(read(`${word}.txt`)) ? `the bytes of ${word}.txt` : "other bytes"}`);

  about = "read-an-object";
  for (const words of [["-t", blob.slice(0, 6)], ["-p", blob.slice(0, 6)], ["-p", "0000"]]) await go("cat-file", ...words);

  about = "stage-files";
  const doc = pick(["guide", "faq", "ideas"]);
  fs.mkdirSync(join(at, "docs"));
  put(`docs/${doc}.md`, [`# ${doc}`]);
  await go("add", `${word}.txt`, `docs/${doc}.md`);
  tell("the index holds:");
  show(".mygit/index");
  await go("add", "nothing.txt");

  about = "write-a-tree";
  put("docs.md", ["# docs"]);
  await go("add", "docs.md");
  const [root = "none"] = await go("write-tree");
  await go("write-tree");

  about = "read-a-tree";
  await go("cat-file", "-t", root);
  const entries = await go("cat-file", "-p", root);
  await go("cat-file", "-p", entries.find((line) => line.endsWith(" docs"))?.split(" ")[2] ?? "none");

  about = "make-a-commit";
  const message = pick(["first commit", "start the list", "my notes"]);
  const [lone = "none"] = await go("commit-tree", root, "-m", message);
  const [next = "none"] = await go("commit-tree", root, "-p", lone.slice(0, 7), "-m", "a second one");
  await go("cat-file", "-p", next);

  about = "commit-and-move-the-branch";
  await go("commit", "-m", message);
  tell(`HEAD says: ${read(".mygit/HEAD").toString().trim()}`);
  tell("refs/heads/main holds:");
  show(".mygit/refs/heads/main");
  await go("commit", "-m", message);

  about = "read-the-history";
  const third = pick(["clean the bike", "send the forms", "read a book"]);
  put(`${word}.txt`, [first, second, third]);
  await quiet("add", `${word}.txt`);
  await go("commit", "-m", `add ${third}`);
  await go("log");

  about = "find-what-changed";
  put(`${word}.txt`, [first, third]);
  fs.rmSync(join(at, `docs/${doc}.md`));
  await go("status");

  about = "staged-or-not";
  for (const words of [["add", `${word}.txt`], ["status"], ["add", "."], ["commit", "-m", "tidy up"], ["status"]]) await go(...words);

  about = "diff-the-lines";
  put(`${word}.txt`, [first, pick(["NOW: call the bank", "LATER: wash the car"]), third, pick(["walk the dog", "plan a trip"])]);
  await go("diff");
  await commit("more to do");

  about = "make-a-branch";
  const feature = pick(["ideas", "draft", "travel"]);
  for (const words of [[], [feature], [feature], []]) await go("branch", ...words);
  await go("cat-file", "-t", feature);

  about = "switch-branches";
  await go("checkout", feature);
  put(`${feature}.txt`, [pick(["a new idea", "a rough draft", "a trip plan"])]);
  await quiet("add", ".");
  await go("commit", "-m", `start ${feature}`);
  for (const name of ["main", feature]) await go("checkout", name), tell(files());

  about = "keep-changes-safe";
  put(`${word}.txt`, [first, "a change of mine"]);
  await go("checkout", "main");
  tell(`${word}.txt still holds the change: ${read(`${word}.txt`).includes("of mine") ? "yes" : "no"}`);
  await commit("keep my change");
  await go("checkout", "main");
  put(`${feature}.txt`, ["not tracked here"]);
  await go("checkout", feature);
  fs.rmSync(join(at, `${feature}.txt`));

  about = "ignore-files";
  const [ext, out] = [pick(["log", "tmp", "bak"]), pick(["build", "dist", "out"])];
  put(".mygitignore", ["# made by the check", `*.${ext}`, `${out}/`, "hello.*"]);
  put(`debug.${ext}`, ["noise"]);
  fs.mkdirSync(join(at, out));
  put(`${out}/app.js`, ["built"]);
  put("hello.txt", ["hello, world"]);
  put(`${pick(["memo", "idea", "draft"])}.md`, ["# not ignored"]);
  for (const words of [["status"], ["add", "."], ["status"]]) await go(...words);
  await quiet("commit", "-m", "ignore what is built");

  about = "write-safely";
  put(`${word}.txt`, [first, "written safely"]);
  fs.writeFileSync(join(at, ".mygit/index.lock"), "");
  await go("add", `${word}.txt`);
  fs.rmSync(join(at, ".mygit/index.lock"));
  for (const words of [["add", `${word}.txt`], ["status"]]) await go(...words);
  tell(`.lock files left in .mygit: ${list(".mygit/").filter((path) => path.endsWith(".lock")).join(", ") || "none"}`);
  await quiet("commit", "-m", "say hello again");
} catch (error) {
  if (error !== "crashed") say("always", `the check stopped: ${cut(error)}`);
}
exit(0);
