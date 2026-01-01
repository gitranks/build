// tpl: a template engine written from nothing, with no library and no template feature of the language.
// It fills a page with data from a JSON file. Start it with: node tpl.ts
import { readFileSync } from "node:fs";
import { createInterface } from "node:readline";

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
type Data = { [key: string]: Json };
type Value = Json | undefined; // undefined: a name the data does not have
type Token = { kind: "text" | "var" | "tag"; text: string };

// A mistake in a page or a file: tpl prints it and waits for the next command.
class TplError extends Error {}
function fail(message: string): never {
  throw new TplError(message);
}

// Split a page into text, {{ }} and {% %}.
function tokenize(src: string): Token[] {
  const tokens: Token[] = [];
  let at = 0;
  while (at < src.length) {
    const open = /\{\{|\{%/g;
    open.lastIndex = at;
    const start = open.exec(src)?.index ?? src.length;
    const text = src.slice(at, start);
    if (text) tokens.push({ kind: "text", text });
    if (start === src.length) break;
    const close = src[start + 1] === "{" ? "}}" : "%}";
    const end = src.indexOf(close, start + 2);
    if (end < 0) fail(`${src.slice(start, start + 2)} is never closed with ${close}`);
    tokens.push({ kind: close === "}}" ? "var" : "tag", text: src.slice(start + 2, end).trim() });
    at = end + 2;
  }
  return tokens;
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

// The value of a name. Only a key the data really has, never one every object has, such as constructor.
function get(data: Data, name: string): Value {
  return Object.hasOwn(data, name) ? data[name] : undefined;
}

// One rule for numbers in both languages: two decimals at most, no zeros at the end.
function num(x: number): string {
  if (!(Math.abs(x) < 1e13)) fail("a number too big to print");
  const cents = Math.floor(x * 100 + 0.5);
  const digits = String(Math.abs(cents)).padStart(3, "0");
  return (cents < 0 ? "-" : "") + `${digits.slice(0, -2)}.${digits.slice(-2)}`.replace(/\.?0+$/, "");
}

// A value as text: true and false as words, null and missing as nothing, a list as its items.
function show(v: Value): string {
  if (typeof v === "string") return v;
  if (typeof v === "boolean") return String(v);
  if (typeof v === "number") return num(v);
  if (Array.isArray(v)) return v.map(show).join(", ");
  return v == null ? "" : "[object]";
}

// Fill the page: each piece of text as it is, each {{ }} with its value.
function render(nodes: Token[], data: Data): string {
  let out = "";
  for (const n of nodes) {
    if (n.kind === "text") out += n.text;
    else if (n.kind === "tag") fail(`unknown tag: ${n.text}`);
    else out += show(get(data, n.text));
  }
  return out;
}

const HELP = [
  "render <page> [data]   fill the page with a JSON file of data",
  "tokens <page>          the pieces of the page",
  "help                   this list",
  "exit                   stop tpl",
];

// A page, with one line end at its end.
const write = (text: string) => process.stdout.write(text.endsWith("\n") ? text : `${text}\n`);

function command(word: string, args: string[]): void {
  if (word === "help") console.log(HELP.join("\n"));
  else if (word === "render" && args.length > 0) {
    const data = readData(args[1]);
    write(render(tokenize(read(args[0])), data));
  }
  else if (word === "tokens" && args.length === 1) for (const t of tokenize(read(args[0]))) console.log(t.kind, JSON.stringify(t.text));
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
