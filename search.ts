// search: a search engine over a folder of text files, with no library.
// Type index docs, then search fox. Start it with: node search.ts
import { createInterface } from "node:readline";

// The commands, as help lists them.
const HELP = [
  "help                  this list",
  "exit                  stop search",
];

// The prompt only at a terminal.
function ask(): void {
  if (process.stdin.isTTY) process.stdout.write("search> ");
}

// Run one command and give back the answer.
function run(name: string, rest: string): string {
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
