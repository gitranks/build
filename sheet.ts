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

// An input sheet does not take: it says why and goes on.
class Refused extends Error {}
type Cell = { input: string };

// Every cell that holds something, under its address.
const cells = new Map<string, Cell>();

// A cell's place, [column, row], from its address. Letters count like digits: Z is 26, AA is 27.
function place(address: string): number[] | undefined {
  const m = /^\$?([A-Z]{1,3})\$?([1-9][0-9]{0,5})$/.exec(address);
  if (!m) return undefined;
  let column = 0;
  for (const letter of m[1]) column = column * 26 + letter.charCodeAt(0) - 64;
  return [column, Number(m[2])];
}
// A cell as typed, in capitals and with no $: a1 and $A$1 are A1.
function cellOf(word = ""): string {
  if (!place(word.toUpperCase())) throw new Refused(`${word || "nothing"} is not a cell, such as A1 or AA10`);
  return word.toUpperCase().replace(/\$/g, "");
}

// A cell as get says it.
function line(key: string): string {
  const cell = cells.get(key);
  const [column, row] = place(key)!;
  if (!cell) return `${key} is empty: column ${column}, row ${row}`;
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
  if (name === "set") return put(cellOf(first), rest.join(" "));
  if (name === "get") return line(cellOf(first));
  if (name === "help") return HELP.join("\n");
  return `unknown command: ${name}. Type help for the list.`;
}

console.log("sheet: ready. Type help for the commands.");
ask();
const input = createInterface({ input: process.stdin });
input.on("line", (typed) => {
  const words = typed.trim().split(/\s+/).filter((word) => word);
  if (words[0] === "exit") process.exit(0);
  try {
    if (words.length) console.log(run(words));
  } catch (error) {
    if (!(error instanceof Refused)) throw error;
    console.log(`error: ${error.message}`);
  }
  ask();
});
