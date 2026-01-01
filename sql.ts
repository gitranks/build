// sql: a small SQL database, written from nothing, with no library.
// You type a statement, such as SELECT * FROM people, and it answers. Start it with: node sql.ts
import { createInterface } from "node:readline";

// What sql knows, as .help shows it.
const HELP = [
  ".tokens <statement>  .help  .exit",
];

type Value = number | string | null; // a number, a text, or NULL: no value at all

// An error in what was typed: sql says it and goes on. Any other error is a bug, and it stops sql.
class SqlError extends Error {}
function fail(message: string): never {
  throw new SqlError(message);
}
const show = (v: Value) => (v === null ? "NULL" : typeof v === "string" ? `'${v}'` : String(v));

// The tokenizer cuts a statement into numbers, 'texts', words and symbols.
type Token = { kind: string; value: Value };
function tokenize(sql: string): Token[] {
  const tokens: Token[] = [];
  for (const m of sql.matchAll(/(-?[0-9]+)|'((?:[^']|'')*)'|([A-Za-z_][A-Za-z0-9_.]*)|(<=|>=|!=|[=<>(),*;])|(\S)/g)) {
    if (m[1] && !Number.isSafeInteger(Number(m[1]))) fail(`the number at character ${m.index + 1} is too big`);
    if (m[1]) tokens.push({ kind: "number", value: Number(m[1]) });
    else if (m[2] !== undefined) tokens.push({ kind: "text", value: m[2].replaceAll("''", "'") });
    else if (m[3]) tokens.push({ kind: "word", value: m[3].toLowerCase() });
    else if (m[4]) tokens.push({ kind: "symbol", value: m[4] });
    else if (m[5] === "'") fail(`the text at character ${m.index + 1} has no closing '`);
    else fail(`unexpected character ${m[5]} at character ${m.index + 1}`);
  }
  return tokens;
}
const shown = (t?: Token) => (!t ? "the end" : t.kind === "text" ? show(t.value) : String(t.value));

// The parser reads the tokens from left to right. at is the next one.
let tokens: Token[] = [];
let at = 0;
// take and token step past the next token when it is what they want, and give its value.
function take(...words: string[]): string | undefined {
  const t = tokens[at];
  if (t && (t.kind === "word" || t.kind === "symbol") && words.includes(t.value as string)) return tokens[at++].value as string;
}
function expect(word: string): void {
  if (!take(word)) fail(`expected ${word.toUpperCase()} but found ${shown(tokens[at])}`);
}
function token(kinds: string[], what: string): Value {
  if (!kinds.includes(tokens[at]?.kind)) fail(`expected ${what} but found ${shown(tokens[at])}`);
  return tokens[at++].value;
}
const name = () => token(["word"], "a name") as string;

function createTable(): string {
  const n = name();
  const columns: string[] = [];
  const types: string[] = [];
  expect("(");
  do {
    columns.push(name());
    types.push(name().toUpperCase());
  } while (take(","));
  expect(")");
  return `read: a table ${n}, with ${columns.map((c, i) => `${c} ${types[i]}`).join(", ")}. It is not kept yet.`;
}

// Run one statement, and give back the answer.
function run(sql: string): string {
  tokens = tokenize(sql);
  at = 0;
  return statement();
}
function statement(): string {
  if (take("create")) return (expect("table"), createTable());
  fail(`unknown statement ${shown(tokens[at])}`);
}
// A line that starts with a dot is a command for sql itself.
function command(line: string): string {
  if (line === ".help") return HELP.join("\n");
  if (line.startsWith(".tokens ")) return tokenize(line.slice(8)).map((t) => `${t.kind} ${shown(t)}`).join(" | ");
  fail(`unknown command ${line.split(" ")[0]}`);
}

console.log("sql: ready. Type .help for the commands.");
const ask = () => process.stdin.isTTY && process.stdout.write("sql> "); // the prompt shows only at a terminal
ask();
createInterface({ input: process.stdin }).on("line", (line) => {
  const text = line.trim();
  if (text === ".exit") process.exit(0);
  try {
    if (text) console.log(text.startsWith(".") ? command(text) : run(text));
  } catch (e) {
    if (!(e instanceof SqlError)) throw e;
    console.log(`error: ${e.message}`);
  }
  ask();
});
