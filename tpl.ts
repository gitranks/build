// tpl: a template engine written from nothing, with no library and no template feature of the language.
// It fills a page with data from a JSON file. Start it with: node tpl.ts
import { readFileSync } from "node:fs";
import { createInterface } from "node:readline";

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
type Data = { [key: string]: Json };

// A mistake in a page or a file: tpl prints it and waits for the next command.
class TplError extends Error {}
function fail(message: string): never {
  throw new TplError(message);
}

function read(file: string): string {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return fail(`no file ${file}`);
  }
}

// The data: a JSON file of one object, or none.
function readData(file: string | undefined): Data {
  if (!file) return {};
  let data: Json = null;
  try {
    data = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    fail(`${file} is missing or not JSON`);
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) fail(`${file} must hold one object, such as {"name": "Ada"}`);
  return data;
}

const HELP = [
  "render <page> [data]   fill the page with a JSON file of data",
  "help                   this list",
  "exit                   stop tpl",
];

// A page, with one line end at its end.
const write = (text: string) => process.stdout.write(text.endsWith("\n") ? text : `${text}\n`);

function command(word: string, args: string[]): void {
  if (word === "help") console.log(HELP.join("\n"));
  else if (word === "render" && args.length > 0) {
    const data = readData(args[1]);
    write(read(args[0])); // the data is read and checked, and used from the step after next
  }
  else {
    const usage = HELP.find((line) => line.startsWith(`${word} `));
    console.log(usage ? `usage: ${usage}` : `unknown command: ${word}. Type help for the list.`);
  }
}

// The prompt: read a line, answer it, again, until exit or the end of the input.
const ask = () => process.stdin.isTTY && process.stdout.write("tpl> ");
ask();
createInterface({ input: process.stdin }).on("line", (line) => {
  const [word = "", ...args] = line.trim().split(/\s+/);
  if (word === "exit") process.exit(0);
  try {
    if (word) command(word, args);
  } catch (e) {
    if (!(e instanceof TplError)) throw e;
    console.log(`error: ${e.message}`);
  }
  ask();
});
