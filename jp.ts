// jp: a JSON parser written from nothing, with no library and without the JSON reader that comes with the language.
// Type a line of JSON, such as [1, "two", true], and jp writes back the value it read. Start it with: node jp.ts
import { createInterface } from "node:readline";

// A value jp reads: each kind of JSON value is one type of the language.
type Json = null | boolean;

// A mistake in the JSON jp reads: what is wrong, and where it is in the text.
class JsonError extends Error {}

// For now, a JSON text is one of three words.
function parse(text: string): Json {
  if (text === "true" || text === "false") return text === "true";
  if (text === "null") return null;
  throw new JsonError("expected a value");
}

// The value as JSON again, on one line and with no spaces: parse it, and the same value comes back.
function write(value: Json): string {
  return String(value); // null, true or false
}

// Read a text, and say what value it holds or what is wrong with it.
function answer(text: string): void {
  try {
    console.log(write(parse(text)));
  } catch (error) {
    if (!(error instanceof JsonError)) throw error;
    console.log(`error: ${error.message}`);
  }
}

const HELP = [
  "<json>                read a JSON value and write it back on one line",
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
    if (word && !command(word, line.trim().slice(word.length).trim())) answer(line);
    ask();
  });
}

repl();
