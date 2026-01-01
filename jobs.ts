// jobs: a job queue, written from nothing, with no library.
// You add jobs, and workers take them and do them, one at a time. Start it with: node jobs.ts
import { createInterface } from "node:readline";

// The commands jobs knows, as help shows them.
const HELP = [
  "help                  this list",
  "exit                  stop jobs",
];

// The prompt jobs> shows only when you type at a terminal, not when another program sends the commands.
function ask(): void {
  if (process.stdin.isTTY) process.stdout.write("jobs> ");
}

// Run one command, its name and then its words, and give back the answer.
function run(words: string[]): string {
  const [name] = words;
  if (name === "help") return HELP.join("\n");
  return `unknown command: ${name}. Type help for the list.`;
}

console.log("jobs: ready. Type help for the commands.");
ask();
const input = createInterface({ input: process.stdin });
input.on("line", (line) => {
  const words = line.trim().split(/\s+/).filter((word) => word);
  if (words[0] === "exit") process.exit(0);
  if (words.length) console.log(run(words));
  ask();
});
