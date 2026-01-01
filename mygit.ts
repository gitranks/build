// mygit: a version control system like Git, written from nothing, with no library.
// Run it in a folder: node mygit.ts <command>
import * as fs from "node:fs";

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

if (command && command !== "init" && !fs.existsSync(DIR)) die("not a mygit repository: run mygit init first");
if (command === "init") {
  if (fs.existsSync(DIR)) console.log("a mygit repository is already here");
  else {
    fs.mkdirSync(`${DIR}/objects`, { recursive: true });
    fs.mkdirSync(`${DIR}/refs/heads`, { recursive: true });
    save(`${DIR}/HEAD`, "ref: refs/heads/main\n");
    console.log("Initialized empty mygit repository in .mygit");
  }
} else if (command) die(`'${command}' is not a mygit command`);
else console.log("usage: mygit <command> [<args>]");
