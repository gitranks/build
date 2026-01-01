// sheet: a spreadsheet engine, written from nothing, with no library.
// You type a command, such as set B1 =A1*2, and it answers. Start it with: node sheet.ts
import { createInterface } from "node:readline";

// The commands sheet knows, as help shows them.
const HELP = [
  "help                this list",
  "exit                stop sheet",
];

// The prompt sheet> shows only at a terminal, not when a program sends the commands.
function ask(): void {
  if (process.stdin.isTTY) process.stdout.write("sheet> ");
}

// Run one command and give back the answer.
function run(words: string[]): string {
  const [name] = words;
  if (name === "help") return HELP.join("\n");
  return `unknown command: ${name}. Type help for the list.`;
}

console.log("sheet: ready. Type help for the commands.");
ask();
const input = createInterface({ input: process.stdin });
input.on("line", (typed) => {
  const words = typed.trim().split(/\s+/).filter((word) => word);
  if (words[0] === "exit") process.exit(0);
  if (words.length) console.log(run(words));
  ask();
});
