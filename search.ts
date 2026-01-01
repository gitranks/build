// search: a search engine over a folder of text files, with no library.
// Type index docs, then search fox. Start it with: node search.ts
import * as fs from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";

// The commands, as help lists them.
const HELP = [
  "index <folder>        read the .txt files of a folder",
  "help                  this list",
  "exit                  stop search",
];

// "no files", "1 file", "2 files": a count and its word.
const count = (n: number, what: string) => `${n || "no"} ${what}${n === 1 ? "" : "s"}`;

// The .txt files of a folder, sorted: a folder gives its names in no fixed order.
function filesOf(folder: string): string[] {
  if (!fs.existsSync(folder) || !fs.statSync(folder).isDirectory()) return [];
  return fs.readdirSync(folder).filter((name) => name.endsWith(".txt") && fs.statSync(join(folder, name)).isFile()).sort();
}

// The prompt only at a terminal.
function ask(): void {
  if (process.stdin.isTTY) process.stdout.write("search> ");
}

// Run one command and give back the answer.
function run(name: string, rest: string): string {
  if (name === "index") {
    if (!rest) return "usage: index <folder>";
    const names = filesOf(rest);
    if (!names.length) return `no .txt files found in ${rest}`;
    const bytes = names.reduce((sum, file) => sum + fs.statSync(join(rest, file)).size, 0);
    return `read ${rest}: ${count(names.length, "file")}, ${count(bytes, "byte")}`;
  }
  if (name === "help") return HELP.join("\n");
  return `unknown command: ${name}. Type help for the list.`;
}

console.log("search: ready. Type help for the commands.");
ask();
createInterface({ input: process.stdin }).on("line", (line) => {
  const [name = "", ...words] = line.trim().split(/\s+/);
  if (name === "exit") process.exit(0);
  if (name) console.log(run(name, words.join(" ")));
  ask();
});
