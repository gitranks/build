// mygit: a version control system like Git, written from nothing, with no library.
// Run it in a folder: node mygit.ts <command>
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import { deflateSync, inflateSync } from "node:zlib";

const [command, ...args] = process.argv.slice(2);
const DIR = ".mygit";

// Stop with a message and exit code 1, as git does.
function die(message: string): never {
  console.error(`fatal: ${message}`);
  process.exit(1);
}

// Write a file whole or not at all: into a .lock file, then a rename puts it in place.
function save(file: string, data: string | Buffer): void {
  let fd = 0;
  try {
    fd = fs.openSync(`${file}.lock`, "wx");
  } catch {
    die(`${file}.lock exists: is another mygit running? If not, delete it`);
  }
  fs.writeSync(fd, data);
  fs.closeSync(fd);
  fs.renameSync(`${file}.lock`, file);
}

// An object is its type, its size, a zero byte and its content. Its id is the SHA-1 of those bytes.
function hashObject(type: string, content: Buffer, write: boolean): string {
  const data = Buffer.concat([Buffer.from(`${type} ${content.length}\0`), content]);
  const id = createHash("sha1").update(data).digest("hex");
  const folder = `${DIR}/objects/${id.slice(0, 2)}`;
  if (write && !fs.existsSync(`${folder}/${id.slice(2)}`)) {
    fs.mkdirSync(folder, { recursive: true });
    save(`${folder}/${id.slice(2)}`, deflateSync(data));
  }
  return id;
}

// Read an object: unzip it and split the header from the content.
function readObject(id: string): { type: string; content: Buffer } {
  const data = inflateSync(fs.readFileSync(`${DIR}/objects/${id.slice(0, 2)}/${id.slice(2)}`));
  return { type: data.toString("utf8", 0, data.indexOf(32)), content: data.subarray(data.indexOf(0) + 1) };
}

// HEAD names the branch you are on. A branch is a file that holds the id of its newest commit.
function branch(): string {
  return fs.readFileSync(`${DIR}/HEAD`, "utf8").trim().slice(16);
}
function tip(name: string): string | undefined {
  const file = `${DIR}/refs/heads/${name}`;
  return /^\w[\w.-]*$/.test(name) && fs.existsSync(file) ? fs.readFileSync(file, "utf8").trim() : undefined;
}

// A name for an object: HEAD, a branch, its id, or the first 4 or more characters of it.
function resolve(name: string): string {
  const id = tip(name === "HEAD" ? branch() : name);
  if (id) return id;
  const folder = `${DIR}/objects/${name.slice(0, 2)}`;
  const ok = /^[0-9a-f]{4,40}$/.test(name) && fs.existsSync(folder);
  const found = ok ? fs.readdirSync(folder).filter((file) => file.length === 38 && (name.slice(0, 2) + file).startsWith(name)) : [];
  if (found.length !== 1) die(found.length ? `short id ${name} is ambiguous` : `not a valid object name: ${name}`);
  return name.slice(0, 2) + found[0];
}

// The index: the next commit's files, a line each: blob id and path. Git's own index is binary.
function readIndex(): Map<string, string> {
  const text = fs.existsSync(`${DIR}/index`) ? fs.readFileSync(`${DIR}/index`, "utf8") : "";
  return new Map(text.split("\n").filter((line) => line).map((line) => [line.slice(41), line.slice(0, 40)]));
}
function writeIndex(index: Map<string, string>): void {
  save(`${DIR}/index`, [...index.keys()].sort().map((path) => `${index.get(path)} ${path}\n`).join(""));
}

// .mygitignore: a name a line, * for any characters, such as *.log. A tracked file is never ignored.
const IGNORE = fs.existsSync(".mygitignore") ? fs.readFileSync(".mygitignore", "utf8").split("\n") : [];
const PATTERNS = IGNORE.map((line) => line.trim().replace(/\/$/, "")).filter((line) => line && !line.startsWith("#"));
const TRACKED = [...readIndex().keys()];
function ignored(name: string, path: string): boolean {
  if (TRACKED.some((file) => file === path || file.startsWith(`${path}/`))) return false;
  return PATTERNS.some((pattern) => new RegExp(`^${pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replaceAll("*", ".*")}$`).test(name));
}

// Every file under a folder, as sorted paths with /. Never .mygit or .git.
function files(folder: string): string[] {
  const found = fs.readdirSync(folder || ".", { withFileTypes: true }).flatMap((entry) => {
    const path = folder ? `${folder}/${entry.name}` : entry.name;
    if (entry.name === DIR || entry.name === ".git" || ignored(entry.name, path)) return [];
    return entry.isDirectory() ? files(path) : [path];
  });
  return found.sort();
}

// Write the tree of a folder of the index, after the trees of the folders in it. Gives its id.
function writeTree(index: Map<string, string>, folder = ""): string {
  const entries = new Map<string, Buffer>();
  const entry = (mode: string, name: string, id: string) => Buffer.concat([Buffer.from(`${mode} ${name}\0`), Buffer.from(id, "hex")]);
  for (const [path, id] of index) {
    if (!path.startsWith(folder)) continue;
    const name = path.slice(folder.length).split("/")[0];
    if (name === path.slice(folder.length)) entries.set(name, entry("100644", name, id));
    else if (!entries.has(`${name}/`)) entries.set(`${name}/`, entry("40000", name, writeTree(index, `${folder}${name}/`)));
  }
  // Git sorts a folder as its name with a / after it.
  return hashObject("tree", Buffer.concat([...entries.keys()].sort().map((key) => entries.get(key) as Buffer)), true);
}

// A tree's entries: a mode, a space, a name, a zero byte, then the id as 20 bytes.
function readTree(id: string): { mode: string; name: string; id: string }[] {
  const data = readObject(id).content;
  const entries = [];
  for (let at = 0; at < data.length; ) {
    const [space, zero] = [data.indexOf(32, at), data.indexOf(0, at)];
    entries.push({ mode: data.toString("utf8", at, space), name: data.toString("utf8", space + 1, zero), id: data.toString("hex", zero + 1, zero + 21) });
    at = zero + 21;
  }
  return entries;
}

// Every file of a commit: path to blob id.
function snapshot(commit: string | undefined, tree = commit && readCommit(commit).tree, folder = ""): Map<string, string> {
  const found = new Map<string, string>();
  for (const entry of tree ? readTree(tree) : []) {
    if (entry.mode === "40000") for (const [path, id] of snapshot(undefined, entry.id, `${folder}${entry.name}/`)) found.set(path, id);
    else found.set(folder + entry.name, entry.id);
  }
  return found;
}

// A commit: its tree, its parents, who made it and when, then the message.
function commitTree(tree: string, parents: string[], message: string): string {
  const env = process.env;
  const date = env.GIT_AUTHOR_DATE ?? `${Math.floor(Date.now() / 1000)} +0000`;
  const who = `${env.GIT_AUTHOR_NAME ?? "You"} <${env.GIT_AUTHOR_EMAIL ?? "you@example.com"}> ${date}`;
  const text = [`tree ${tree}`, ...parents.map((id) => `parent ${id}`), `author ${who}`, `committer ${who}`, "", message, ""];
  return hashObject("commit", Buffer.from(text.join("\n")), true);
}
function readCommit(id: string): { tree: string; parents: string[]; date: number; message: string } {
  const text = readObject(id).content.toString("utf8");
  const parents = [...text.matchAll(/^parent (\w+)$/gm)].map((match) => match[1]);
  const date = Number(text.match(/^committer .* (\d+) \S+$/m)?.[1]);
  return { tree: text.slice(5, 45), parents, date, message: text.slice(text.indexOf("\n\n") + 2).trim() };
}

// Each path that differs, with git's letters: index against last commit, folder against index.
function changes(): [string, string][] {
  const last = snapshot(tip(branch()));
  const index = readIndex();
  const work = new Map(files("").map((path) => [path, hashObject("blob", fs.readFileSync(path), false)]));
  const found: [string, string][] = [];
  for (const path of [...new Set([...last.keys(), ...index.keys(), ...work.keys()])].sort()) {
    const [was, staged, now] = [last.get(path), index.get(path), work.get(path)];
    if (!was && !staged) found.push(["??", path]);
    const x = was === staged ? " " : !was ? "A" : !staged ? "D" : "M";
    const y = !staged || staged === now ? " " : !now ? "D" : "M";
    if (staged && x + y !== "  ") found.push([x + y, path]);
    else if (!staged && was) found.push([`${x} `, path]);
  }
  return found;
}

// Stop if a change would be lost: a changed file, or an untracked one in the way.
function guard(next: Map<string, string>): void {
  if (changes().some(([code, path]) => code !== "??" || next.has(path))) die("your changes would be lost: commit them first");
}

// Make the folder and the index hold these files.
function moveTo(next: Map<string, string>): void {
  const index = readIndex();
  for (const path of index.keys()) {
    if (next.has(path)) continue;
    fs.rmSync(path, { force: true });
    // A folder left empty goes too, as in git.
    for (let dir = path.slice(0, Math.max(path.lastIndexOf("/"), 0)); dir && fs.existsSync(dir) && !fs.readdirSync(dir).length; ) {
      fs.rmdirSync(dir);
      dir = dir.slice(0, Math.max(dir.lastIndexOf("/"), 0));
    }
  }
  for (const [path, id] of next) {
    if (index.get(path) === id && fs.existsSync(path)) continue;
    if (path.includes("/")) fs.mkdirSync(path.slice(0, path.lastIndexOf("/")), { recursive: true });
    fs.writeFileSync(path, readObject(id).content);
  }
  writeIndex(next);
}

const lines = (data: Buffer) => (data.length ? data.toString("utf8").replace(/\n$/, "").split("\n") : []);

// The longest common subsequence of two lists of lines: the pairs of places that match.
function lcs(a: string[], b: string[]): [number, number][] {
  const len = [...a, ""].map(() => new Array(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) len[i][j] = a[i] === b[j] ? len[i + 1][j + 1] + 1 : Math.max(len[i + 1][j], len[i][j + 1]);
  }
  const pairs: [number, number][] = [];
  for (let i = 0, j = 0; i < a.length && j < b.length; ) {
    if (a[i] === b[j]) pairs.push([i++, j++]);
    else if (len[i + 1][j] >= len[i][j + 1]) i++;
    else j++;
  }
  return pairs;
}

// The merge base: a commit a and b both reach that no other such commit comes after, the first met from b.
function mergeBase(a: string, b: string): string | undefined {
  const reach = (...ids: string[]) => {
    const seen = new Set<string>();
    for (const todo = ids; todo.length; ) {
      const next = todo.shift() as string;
      if (!seen.has(next)) todo.push(...readCommit(next).parents);
      seen.add(next);
    }
    return seen;
  };
  const mine = reach(a);
  const common = [...reach(b)].filter((id) => mine.has(id));
  // One walk from all their parents finds each common commit that another one comes after.
  const older = reach(...common.flatMap((id) => readCommit(id).parents));
  return common.find((id) => !older.has(id));
}

// Merge a file: take what one side changed, and mark where both changed the same lines.
function mergeFile(ids: (string | undefined)[], name: string): [string, boolean] {
  const [b, o, t] = ids.map((id) => (id ? lines(readObject(id).content) : []));
  const [mo, mt] = [new Map(lcs(b, o)), new Map(lcs(b, t))];
  const same = (x: string[], y: string[]) => x.length === y.length && x.every((line, i) => line === y[i]);
  const out: string[] = [];
  let [i, j, k, conflict] = [0, 0, 0, false];
  for (let x = 0; x <= b.length; x++) {
    if (x < b.length && !(mo.has(x) && mt.has(x))) continue;
    const [y, z] = x < b.length ? [mo.get(x) as number, mt.get(x) as number] : [o.length, t.length];
    const [B, O, T] = [b.slice(i, x), o.slice(j, y), t.slice(k, z)];
    if (same(O, B) || same(O, T)) out.push(...T);
    else if (same(T, B)) out.push(...O);
    else {
      out.push("<<<<<<< HEAD", ...O, "=======", ...T, `>>>>>>> ${name}`);
      conflict = true;
    }
    if (x < b.length) out.push(b[x]);
    [i, j, k] = [x + 1, y + 1, z + 1];
  }
  return [hashObject("blob", Buffer.from(out.map((line) => `${line}\n`).join("")), true), conflict];
}

if (command && command !== "init" && !fs.existsSync(DIR)) die("not a mygit repository: run mygit init first");
if (command === "init") {
  if (fs.existsSync(DIR)) console.log("a mygit repository is already here");
  else {
    fs.mkdirSync(`${DIR}/objects`, { recursive: true });
    fs.mkdirSync(`${DIR}/refs/heads`, { recursive: true });
    save(`${DIR}/HEAD`, "ref: refs/heads/main\n");
    console.log("Initialized empty mygit repository in .mygit");
  }
} else if (command === "hash-object") {
  const file = args[args.length - 1];
  if (!file || !fs.existsSync(file) || fs.statSync(file).isDirectory()) die(`could not read ${file ?? "a file"}`);
  console.log(hashObject("blob", fs.readFileSync(file), args[0] === "-w"));
} else if (command === "cat-file") {
  if (!["-t", "-p"].includes(args[0]) || !args[1]) die("usage: mygit cat-file (-t | -p) <object>");
  const id = resolve(args[1]);
  const { type, content } = readObject(id);
  if (args[0] === "-t") console.log(type);
  else if (type === "tree") for (const e of readTree(id)) console.log(`${e.mode.padStart(6, "0")} ${e.mode === "40000" ? "tree" : "blob"} ${e.id} ${e.name}`);
  else process.stdout.write(content);
} else if (command === "add") {
  if (!args.length) die("usage: mygit add <path>...");
  const index = readIndex();
  for (const arg of args) {
    const path = arg.replaceAll("\\", "/").replace(/^\.(\/|$)/, "").replace(/\/$/, "");
    const found = !path || fs.existsSync(path) ? (fs.statSync(path || ".").isDirectory() ? files(path) : [path]) : [];
    // A file in the index that is gone from the folder is staged as deleted.
    const inside = (file: string) => !path || file === path || file.startsWith(`${path}/`);
    if (!found.length && ![...index.keys()].some(inside)) die(`pathspec '${arg}' did not match any files`);
    for (const file of index.keys()) if (inside(file) && !fs.existsSync(file)) index.delete(file);
    for (const file of found) index.set(file, hashObject("blob", fs.readFileSync(file), true));
  }
  writeIndex(index);
} else if (command === "write-tree") {
  console.log(writeTree(readIndex()));
} else if (command === "commit-tree") {
  const at = args.indexOf("-m");
  const parents = args.flatMap((word, i) => (args[i - 1] === "-p" ? [resolve(word)] : []));
  if (!args[0] || at < 0 || !args[at + 1]) die("usage: mygit commit-tree <tree> [-p <parent>] -m <message>");
  console.log(commitTree(resolve(args[0]), parents, args[at + 1]));
} else if (command === "commit") {
  if (args[0] !== "-m" || !args[1]) die("usage: mygit commit -m <message>");
  const index = readIndex();
  const parent = tip(branch());
  // A merge stopped by a conflict left MERGE_HEAD: the commit that ends it has it as second parent.
  const merging = fs.existsSync(`${DIR}/MERGE_HEAD`) ? [fs.readFileSync(`${DIR}/MERGE_HEAD`, "utf8").trim()] : [];
  const marked = [...index].find(([, id]) => merging.length && /^<<<<<<< /m.test(readObject(id).content.toString("utf8")));
  if (marked) die(`${marked[0]} still has conflict markers: fix it, add it, then commit`);
  const tree = writeTree(index);
  if (parent && !merging.length && readCommit(parent).tree === tree) die("nothing to commit, working tree clean");
  const id = commitTree(tree, parent ? [parent, ...merging] : [], args[1]);
  save(`${DIR}/refs/heads/${branch()}`, `${id}\n`);
  fs.rmSync(`${DIR}/MERGE_HEAD`, { force: true });
  console.log(`[${branch()} ${id.slice(0, 7)}] ${args[1]}`);
} else if (command === "log") {
  const seen = new Set<string>();
  const todo = new Map([[resolve("HEAD"), readCommit(resolve("HEAD"))]]);
  while (todo.size) {
    // Newest first, as git log shows them; the id breaks a tie.
    const [id, commit] = [...todo].sort(([a, x], [b, y]) => y.date - x.date || (a < b ? -1 : 1))[0];
    todo.delete(id);
    seen.add(id);
    console.log(`${id.slice(0, 7)} ${commit.message}`);
    for (const parent of commit.parents) if (!seen.has(parent)) todo.set(parent, readCommit(parent));
  }
} else if (command === "status") {
  const found = changes();
  console.log(found.length ? found.map(([code, path]) => `${code} ${path}`).join("\n") : "nothing to commit, working tree clean");
} else if (command === "diff") {
  for (const [path, id] of readIndex()) {
    const now = fs.existsSync(path) ? fs.readFileSync(path) : Buffer.alloc(0);
    if (hashObject("blob", now, false) === id) continue;
    const [a, b] = [lines(readObject(id).content), lines(now)];
    console.log(`--- a/${path}\n+++ b/${path}`);
    let [i, j] = [0, 0];
    for (const [x, y] of [...lcs(a, b), [a.length, b.length]]) {
      while (i < x) console.log(`-${a[i++]}`);
      while (j < y) console.log(`+${b[j++]}`);
      if (i < a.length) console.log(` ${a[i++]}`), j++;
    }
  }
} else if (command === "branch") {
  const name = args[0];
  // A name that ends in .lock would clash with the lock files.
  const names = fs.readdirSync(`${DIR}/refs/heads`).filter((each) => !each.endsWith(".lock"));
  if (!name) for (const each of names.sort()) console.log(`${each === branch() ? "*" : " "} ${each}`);
  else if (!/^\w[\w.-]*$/.test(name) || name.endsWith(".lock")) die(`'${name}' is not a good branch name`);
  else if (tip(name)) die(`a branch named '${name}' already exists`);
  else save(`${DIR}/refs/heads/${name}`, `${resolve("HEAD")}\n`);
} else if (command === "checkout") {
  const target = tip(args[0] ?? "") ?? die(`no branch named '${args[0] ?? ""}'`);
  const next = snapshot(target);
  guard(next);
  moveTo(next);
  save(`${DIR}/HEAD`, `ref: refs/heads/${args[0]}\n`);
  console.log(`switched to branch '${args[0]}'`);
} else if (command === "merge-base") {
  if (args.length !== 2) die("usage: mygit merge-base <commit> <commit>");
  console.log(mergeBase(resolve(args[0]), resolve(args[1])) ?? "no common commit");
} else if (command === "merge") {
  const theirs = tip(args[0] ?? "") ?? die(`no branch named '${args[0] ?? ""}'`);
  const ours = resolve("HEAD");
  const base = mergeBase(ours, theirs);
  if (base === theirs) console.log("already up to date");
  else if (base === ours) {
    const next = snapshot(theirs);
    guard(next);
    moveTo(next);
    save(`${DIR}/refs/heads/${branch()}`, `${theirs}\n`);
    console.log(`fast-forward to ${theirs.slice(0, 7)}`);
  } else {
    // For each file: if one side left it as the base had it, take the other side's.
    const [b, o, t] = [base, ours, theirs].map((id) => snapshot(id));
    const next = new Map<string, string>();
    const conflicts: string[] = [];
    for (const path of [...new Set([...b.keys(), ...o.keys(), ...t.keys()])].sort()) {
      const [was, mine, other] = [b.get(path), o.get(path), t.get(path)];
      let id = was === mine ? other : mine;
      if (mine !== other && was !== other && was !== mine) {
        const [merged, conflict] = mergeFile([was, mine, other], args[0]);
        if (conflict) conflicts.push(path);
        id = merged;
      }
      if (id) next.set(path, id);
    }
    guard(next);
    moveTo(next);
    if (conflicts.length) {
      // Stop with markers in the files, and MERGE_HEAD to say what is being merged.
      save(`${DIR}/MERGE_HEAD`, `${theirs}\n`);
      console.log(`conflict in ${conflicts.join(", ")}: fix, add, then commit`);
      process.exit(1);
    }
    const id = commitTree(writeTree(next), [ours, theirs], `Merge branch '${args[0]}'`);
    save(`${DIR}/refs/heads/${branch()}`, `${id}\n`);
    console.log(`merged '${args[0]}' as ${id.slice(0, 7)}`);
  }
} else if (command) die(`'${command}' is not a mygit command`);
else console.log("usage: mygit <command> [<args>]");
