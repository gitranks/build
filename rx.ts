// rx: a regex engine, written from nothing, with no library and no RegExp.
// You type match a*b aaab, and it answers where the pattern matched. Start it with: node rx.ts
import { createInterface } from "node:readline";

// The commands rx knows, as help shows them.
const HELP = [
  "help                     this list",
  "exit                     stop rx",
];

// Split off the first word: "find a+ x y" gives "find" and "a+ x y".
function cut(line: string): [string, string] {
  const at = line.indexOf(" ");
  return at < 0 ? [line, ""] : [line.slice(0, at), line.slice(at + 1)];
}

// One command, and its answer.
function run(line: string): string {
  const [name, rest] = cut(line);
  if (name === "help") return HELP.join("\n");
  return `unknown command: ${name}. Type help for the list.`;
}

console.log("rx: ready. Type help for the commands.");
// The prompt rx> shows only when you type at a terminal, not when another program sends the commands.
const ask = () => process.stdin.isTTY && process.stdout.write("rx> ");
ask();
createInterface({ input: process.stdin }).on("line", (line) => {
  const words = line.trim();
  if (cut(words)[0] === "exit") process.exit(0);
  if (words) console.log(run(words));
  ask();
});
