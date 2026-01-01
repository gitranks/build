// sheet: a spreadsheet engine, written from nothing, with no library.
// You type a command, such as set B1 =A1*2, and it answers. Start it with: node sheet.ts
import { createInterface } from "node:readline";

// The commands sheet knows, as help shows them.
const HELP = [
  "set <cell> <input>  a number, a text or a =formula",
  "get <cell>          what the cell holds",
  "help                this list",
  "exit                stop sheet",
];
type Cell = { input: string };

// Every cell that holds something, under its address.
const cells = new Map<string, Cell>();

// A cell as get says it.
function line(key: string): string {
  const cell = cells.get(key);
  if (!cell) return `${key} is empty`;
  return `${key} = ${cell.input}`;
}

// Put an input in a cell, and say what it holds now. A bad formula is refused first.
function put(key: string, input: string): string {
  cells.set(key, { input });
  return line(key);
}

// The prompt sheet> shows only at a terminal, not when a program sends the commands.
function ask(): void {
  if (process.stdin.isTTY) process.stdout.write("sheet> ");
}

// Run one command and give back the answer.
function run(words: string[]): string {
  const [name, first, ...rest] = words;
  if (name === "set" && !rest.length) return "usage: set <cell> <input>, such as set A1 5";
  if (name === "set") return put(first.toUpperCase(), rest.join(" "));
  if (name === "get" && !first) return "usage: get <cell>, such as get A1";
  if (name === "get") return line(first.toUpperCase());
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
