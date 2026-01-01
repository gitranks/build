// mygit: a version control system like Git, written from nothing, with no library.
// Run it in a folder: node mygit.ts <command>
import * as fs from "node:fs";

const [command, ...args] = process.argv.slice(2);

// Stop with a message and exit code 1, as git does.
function die(message: string): never {
  console.error(`fatal: ${message}`);
  process.exit(1);
}

if (command) die(`'${command}' is not a mygit command`);
else console.log("usage: mygit <command> [<args>]");
