// The quiet check of a step: it starts minish in a folder of its own, sends it one line for each case, and prints
// each line after a $ with what came back, as a terminal shows them. It decides nothing: GitRanks compares the print.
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
const MINISH = resolve("minish.ts");
if (!fs.existsSync(MINISH)) {
  console.log("minish.ts is not in this folder: run the check in the build's folder");
  process.exit(0);
}
const folder = fs.mkdtempSync(join(tmpdir(), "minish-check-"));
const work = join(folder, "work"); // the folder minish runs in
fs.mkdirSync(work);
fs.cpSync("tools", join(work, "tools"), { recursive: true });

// A line as the print shows it: the check's folder as <folder>, the runtime as <node>, and / between folders.
const swaps = [...new Set([fs.realpathSync.native(work), fs.realpathSync(work), work])]
  .sort((a, b) => b.length - a.length)
  .map((place) => [place, "<folder>"])
  .concat([[process.execPath, "<node>"]])
  .map(([place, name]) => [new RegExp(place.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), process.platform === "win32" ? "gi" : "g"), name]);
function clean(line) {
  let out = line;
  for (const [place, name] of swaps) out = out.replace(place, name);
  return out === line ? line : out.replace(/\\/g, "/");
}

// The cases: each one line for minish, with the step it is about and the files to show after it.
const cases = [];
const exits = [];
const line = (about, text, files = []) => cases.push({ about, text, files });
const MARK = "echo check-mark-4417"; // the line after each case: what it prints says the case's answer ended
line("read-a-line", `${pick(["fly", "jump", "sing"])}-now ${pick(["away", "high", "fast"])}`);
line("read-a-line", "   ");
line("read-a-line", `   ${pick(["hello", "stop", "list"])}-there   `);
line("echo-and-exit", `echo ${pick(["hello world", "one   two    three", "a b   c"])}`);
line("echo-and-exit", `echo-all ${pick(["hi", "loud"])}`);
line("echo-and-exit", `  echo   ${pick(["spaces", "gaps"])}   at   the   ends  `);
const w = pick(["red", "blue", "green"]);
const w2 = pick(["sky", "sea", "sun"]);
line("escape-a-character", `echo ${w}\\ \\ \\ ${w2}`);
line("escape-a-character", `echo back\\\\slash it\\'s ${pick(["2\\*3", "a\\?b"])}`);
line("escape-a-character", "echo end\\");
line("single-quotes", `echo '${w}    ${w2}'`);
line("single-quotes", "echo 'a\\b' '' c");
line("single-quotes", `echo '${pick(["don", "can", "won"])}'\\''t'`);
line("single-quotes", `echo '${pick(["not closed", "half"])}`);
line("double-quotes", `echo "${w}   ${w2}" "it's"`);
line("double-quotes", `echo "say \\"${pick(["hi", "yes", "no"])}\\"" "a\\b"`);
line("double-quotes", `echo "'"'"'`);
line("double-quotes", `echo "${pick(["half", "open"])}`);
const name = pick(["GREETING", "COLOR", "CITY"]);
line("variables", `export ${name}=${pick(["hello", "teal", "Kyiv"])}`);
line("variables", `echo $${name} "$${name}" '$${name}'`);
line("variables", `export SPACED="${pick(["a   b", "x  y  z"])}"`);
line("variables", "echo [$SPACED]");
line("variables", `echo [$NO_SUCH_${pick(["THING", "NAME"])}] cost \\$5 $`);
line("variables", `export ${pick(["1BAD", "NO-DASH"])}=x`);
const a = pick([6, 7, 12]);
line("run-a-program", `$NODE -e "console.log(${a} * ${pick([7, 9, 11])})"`);
line("run-a-program", `export WHO=${pick(["Ada", "Linus", "Grace"])}`);
line("run-a-program", `$NODE -e "console.log(process.argv[1] + '|', 'hi', process.env.WHO)" "two  ${w}"`);
line("run-a-program", `nosuch${pick(["thing", "tool", "program"])}`);
line("several-commands", `echo one; echo two;echo ${pick(["three", "more"])}`);
line("several-commands", `echo "a;b" c\\;d 'e;f'`);
line("several-commands", `$NODE -e "console.log('first')"; echo then`);
line("several-commands", `echo ${w};;echo ${w2};`);
const code = pick([3, 5, 42]);
exits.push({ about: "exit-codes", text: `exit ${pick([3, 7, 42])}` }, { about: "exit-codes", text: "echo after" });
line("exit-codes", `$NODE -e "process.exit(${code})"; echo $?`);
line("exit-codes", "nosuch; echo $?");
line("exit-codes", "echo ok; echo $?");
line("exit-codes", `exit ${pick(["abc", "3x", "-1"])}; echo $?`);
const dir = pick(["notes", "songs", "boxes"]);
for (const file of ["b.txt", "a.txt", "ab.txt", "c.md", ".hidden.txt"]) {
  fs.mkdirSync(join(work, dir), { recursive: true });
  fs.writeFileSync(join(work, dir, file), "");
}
line("cd-and-pwd", `cd ${dir}; pwd; cd ..; pwd`);
line("cd-and-pwd", `cd ${pick(["nowhere", "lost"])}; echo $?`);
line("cd-and-pwd", `$NODE -e "process.chdir('${dir}')"; pwd`);
line("and-and-or", "echo a && echo b || echo c");
line("and-and-or", `nosuch || echo ${pick(["fallback", "plan b"])}`);
line("and-and-or", `$NODE -e "process.exit(${code})" && echo yes || echo failed with $?`);
line("and-and-or", 'echo one && $NODE -e "process.exit(2)" && echo never; echo code $?');
const f = pick(["notes", "list", "out"]);
line("write-to-a-file", `$NODE -e "console.log('${w}')" > ${f}.txt`, [`${f}.txt`]);
line("write-to-a-file", `echo ${w2} > echo.txt`, ["echo.txt"]);
line("write-to-a-file", `echo x ${pick([">", "; echo y >"])}`);
line("write-to-a-file", `$NODE -e "console.log(1)" > no/such/folder/x.txt; echo $?`);
line("builtins-write-too", `echo ${w} > b.txt; echo ${pick(["more", "again"])} >> b.txt`, ["b.txt"]);
line("builtins-write-too", "pwd > p.txt", ["p.txt"]);
line("read-from-a-file", `echo ${w} > in.txt; $NODE tools/upper.mjs < in.txt`);
line("read-from-a-file", `$NODE tools/upper.mjs < ${pick(["missing", "gone"])}.txt; echo $?`);
line("read-from-a-file", `echo < in.txt ${w2}`);
line("pipes", `$NODE -e "console.log('${w2}')" | $NODE tools/upper.mjs`);
line("pipes", `echo x ${pick(["|", "| | echo y"])}`);
line("builtins-in-pipes", `echo ${a} ${w2} | $NODE tools/head.mjs | $NODE tools/upper.mjs`);
line("builtins-in-pipes", "cd nowhere | $NODE tools/upper.mjs; echo $?");
line("close-the-pipe", "$NODE tools/yes.mjs | $NODE tools/head.mjs");
line("close-the-pipe", `$NODE tools/yes.mjs | echo ${w}`);
line("close-the-pipe", "$NODE tools/yes.mjs | nosuch; echo $?");
line("errors-apart", `cd ${pick(["nowhere", "lost"])} > o.txt`, ["o.txt"]);
line("errors-apart", `$NODE -e "console.error('oops'); console.log('fine')" 2> e.txt`, ["e.txt"]);
line("errors-apart", `nosuch 2> e2.txt; echo $?`, ["e2.txt"]);
line("errors-apart", "cd nowhere 2> e3.txt", ["e3.txt"]);
line("wildcards", `cd ${dir}; echo *.txt; echo ?.txt; echo *.${pick(["csv", "png"])}; cd ..`);
line("wildcards", `cd ${dir}; echo '*.txt' "?.md" \\*; cd ..`);
line("wildcards", `export P="*.md"; cd ${dir}; echo $P; cd ..`);
line("wildcards", `cd ${dir}; $NODE -e "console.log(process.argv.length - 1)" *; cd ..`);

// Start minish with these lines as its input. Its output and its errors go to one file, in the order they came, as
// on a screen. Files, not pipes: a program minish started and left running can not keep the check waiting. All the
// runs together get 22 seconds.
const deadline = Date.now() + 22000;
function session(lines) {
  fs.writeFileSync(join(folder, "in.txt"), lines.map((text) => text + "\n").join(""));
  const input = fs.openSync(join(folder, "in.txt"), "r");
  const output = fs.openSync(join(folder, "out.txt"), "w");
  // --no-warnings: a warning of Node's own, such as one about a package.json in a folder above, names a path.
  const run = spawnSync(process.execPath, ["--no-warnings", MINISH], { cwd: work, stdio: [input, output, output], timeout: Math.max(1000, deadline - Date.now()) });
  fs.closeSync(input);
  fs.closeSync(output);
  const text = fs.readFileSync(join(folder, "out.txt"), "utf8").replace(/\n$/, "");
  return { code: run.status, lines: text ? text.split("\n").map((line) => line.replace(/\s+$/, "")) : [] };
}

// A file a case wrote, as it is after the run.
function shownFile(about, file) {
  const path = join(work, file);
  const text = fs.existsSync(path) ? fs.readFileSync(path, "utf8").replace(/\r/g, "") : null;
  const lines = text === null ? ["(no such file)"] : text ? text.replace(/\n$/, "").split("\n") : ["(empty)"];
  return lines.map((line) => [about, `${file}: ${clean(line)}`]);
}

// Print a run: each case's line after a $, then what minish printed for it, up to the mark that follows the case.
// A crash's lines are cut, and its error kept with each path cut to its file's name: minish's own when minish
// stopped there, or else a program's that minish ran.
function show(run, list, first, end) {
  const chunks = [[]];
  for (const line of run.lines) {
    if (line.includes("check-mark-4417")) chunks.push([]);
    else chunks[chunks.length - 1].push(line);
  }
  const crashes = chunks.map((chunk, k) => {
    const at = chunk.findIndex((line) => /^(file:\/\/\/|node:\w|\[eval\]|Traceback \(most recent call last\)|([A-Za-z]:)?[\\/].*:\d+$)/.test(line));
    if (at < 0) return null;
    const error = chunk.slice(at).find((line) => /^[\w.]*(Error|Exception)\b/.test(line)) ?? chunk[at];
    chunks[k] = chunk.slice(0, at);
    return clean(error.replace(/(['"])[^'"]*[\\/]([^\\/'"]*)\1/g, "$1$2$1"));
  });
  const own = run.code !== 0 && run.code !== null && crashes[chunks.length - 1];
  const after = (k, about) => crashes[k] && !(own && k === chunks.length - 1) && said.push([about, `a program it ran crashed: ${crashes[k]}`]);
  if (first) {
    for (const line of chunks[0]) said.push([first, clean(line)]);
    after(0, first);
  }
  list.forEach((one, k) => {
    const at = k + (first ? 1 : 0);
    if (at >= chunks.length) return;
    said.push([one.about, `$ ${one.text}`.trimEnd()]);
    for (const text of chunks[at]) said.push([one.about, clean(text)]);
    after(at, one.about);
    for (const file of one.files ?? []) said.push(...shownFile(one.about, file));
  });
  if (own) said.push(["always", `minish crashed: ${own}`]);
  if (run.code === null) said.push(["always", "minish did not stop when its input ended, so the check stopped there"]);
  else if (end) said.push([end, `minish stopped with code ${run.code}`]);
}

const main = session([MARK, ...cases.flatMap((one) => [one.text, MARK])]);
show(main, cases, "what-you-will-build");
if (exits.length && main.code !== null) show(session(exits.flatMap((one) => [one.text, MARK])), exits, null, exits[0].about);
try {
  fs.rmSync(folder, { recursive: true, force: true });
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
