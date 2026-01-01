// mygit: a version control system like Git, written from nothing, with no library.
// Run it in a folder: node mygit.ts <command>
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import { deflateSync } from "node:zlib";

const [command, ...args] = process.argv.slice(2);
const DIR = ".mygit";

// Stop with a message and exit code 1, as git does.
function die(message: string): never {
  console.error(`fatal: ${message}`);
  process.exit(1);
}

// Write a file of the repository.
function save(file: string, data: string | Buffer): void {
  fs.writeFileSync(file, data);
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
} else if (command) die(`'${command}' is not a mygit command`);
else console.log("usage: mygit <command> [<args>]");
