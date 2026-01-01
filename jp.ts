// jp: a JSON parser written from nothing, with no library and without the JSON reader that comes with the language.
// Type a line of JSON, such as [1, "two", true], and jp writes back the value it read. Start it with: node jp.ts
import { createInterface } from "node:readline";

const HELP = [
  "help                  this list",
  "exit                  stop jp",
];

// A command, such as help: true when the line was one.
function command(word: string, rest: string): boolean {
  if (word === "help") for (const line of HELP) console.log(line);
  else return false;
  return true;
}

// The prompt: read a line, answer it, and again, until exit or the end of the input.
function repl(): void {
  const ask = () => process.stdin.isTTY && process.stdout.write("jp> ");
  ask();
  createInterface({ input: process.stdin }).on("line", (line) => {
    const [word] = line.trim().split(/\s+/);
    if (word === "exit") process.exit(0);
    if (word && !command(word, line.trim().slice(word.length).trim())) console.log(`jp reads no JSON yet: ${line.trim()}`);
    ask();
  });
}

repl();
