// jp: a JSON parser written from nothing, with no library and without the JSON reader that comes with the language.
// Type a line of JSON, such as [1, "two", true], and jp writes back the value it read. Start it with: node jp.ts
import { createInterface } from "node:readline";

// A value jp reads: each kind of JSON value is one type of the language.
type Json = null | boolean | bigint | number | string | Json[] | Map<string, Json>;

const MAX_DEPTH = 100; // arrays and objects inside each other
const MAX_NUMBER = 100; // characters in one number

// A mistake in the JSON jp reads: what is wrong, and where it is in the text.
class JsonError extends Error {
  pos: number;
  constructor(message: string, pos: number) {
    super(message);
    this.pos = pos;
  }
}

// What jp found where it stopped: a character in quotes, the code of one that does not show, or the end.
function found(text: string, pos: number): string {
  const code = text.codePointAt(pos);
  if (code === undefined) return "the end";
  if (code > 32 && code < 127) return `'${text[pos]}'`;
  return `U+${code.toString(16).toUpperCase().padStart(4, "0")}`;
}

const LITERALS: [string, Json][] = [["true", true], ["false", false], ["null", null]];
const isDigit = (ch: string | undefined) => ch !== undefined && ch >= "0" && ch <= "9";
const ESCAPES = new Map([['"', '"'], ["\\", "\\"], ["/", "/"], ["b", "\b"], ["f", "\f"], ["n", "\n"], ["r", "\r"], ["t", "\t"]]);
const isHex = (ch: string | undefined) => ch !== undefined && /^[0-9a-fA-F]$/.test(ch);

// Reads one JSON text by recursive descent: one method for each kind of value, and value() picks which.
class Parser {
  pos = 0; // where the parser is in the text
  depth = 0; // the arrays and objects open around pos
  text: string;
  constructor(text: string) {
    this.text = text;
  }

  fail(expected: string): never {
    throw new JsonError(`expected ${expected}, found ${found(this.text, this.pos)}`, this.pos);
  }

  // The whole text is one value, with nothing after it.
  parse(): Json {
    const value = this.value();
    this.space();
    if (this.pos < this.text.length) this.fail("the end");
    return value;
  }

  // JSON's whitespace is these four characters and no other.
  space(): void {
    while (this.pos < this.text.length && " \t\n\r".includes(this.text[this.pos])) this.pos++;
  }

  value(): Json {
    this.space();
    if (this.text[this.pos] === "[") return this.array();
    if (this.text[this.pos] === "{") return this.object();
    return this.scalar();
  }

  // A value that holds no other value: a string, a number, true, false or null.
  scalar(): Json {
    if (this.text[this.pos] === '"') return this.string();
    if (this.text[this.pos] === "-" || isDigit(this.text[this.pos])) return this.number();
    for (const [word, value] of LITERALS) {
      if (this.text.startsWith(word, this.pos)) {
        this.pos += word.length;
        return value;
      }
    }
    this.fail("a value");
  }

  digits(): void {
    if (!isDigit(this.text[this.pos])) this.fail("a digit");
    while (isDigit(this.text[this.pos])) this.pos++;
  }

  // -? (0 | 1-9 digits*) (. digits)? ((e | E) (+ | -)? digits)?
  number(): Json {
    const start = this.pos;
    if (this.text[this.pos] === "-") this.pos++;
    if (this.text[this.pos] === "0") {
      this.pos++;
      if (isDigit(this.text[this.pos])) throw new JsonError("a number can not start with 0 and another digit", this.pos);
    } else this.digits();
    let float = false;
    if (this.text[this.pos] === ".") {
      this.pos++;
      this.digits();
      float = true;
    }
    if (this.text[this.pos] === "e" || this.text[this.pos] === "E") {
      this.pos++;
      if (this.text[this.pos] === "+" || this.text[this.pos] === "-") this.pos++;
      this.digits();
      float = true;
    }
    const text = this.text.slice(start, this.pos);
    if (text.length > MAX_NUMBER) throw new JsonError(`number too long: more than ${MAX_NUMBER} characters`, start);
    if (!float) return BigInt(text);
    const value = Number(text);
    if (!Number.isFinite(value)) throw new JsonError("number too big for a float", start);
    return value;
  }

  string(): string {
    this.pos++; // the opening "
    let out = "";
    for (;;) {
      const ch = this.text[this.pos];
      if (ch === '"') break;
      if (ch === undefined || ch < " ") this.fail('a character or " to end the string');
      if (ch === "\\") out += this.escape();
      else {
        out += ch;
        this.pos++;
      }
    }
    this.pos++;
    return out;
  }

  escape(): string {
    this.pos++; // the \
    const ch = this.text[this.pos];
    if (ch === "u") return this.unicode();
    const short = ESCAPES.get(ch);
    if (short === undefined) this.fail('an escape: one of " \\ / b f n r t u');
    this.pos++;
    return short;
  }

  // Four hex digits after \u: a code from 0000 to ffff.
  hex(): number {
    this.pos++; // the u
    for (let i = 0; i < 4; i++) {
      if (!isHex(this.text[this.pos])) this.fail("a hex digit");
      this.pos++;
    }
    return parseInt(this.text.slice(this.pos - 4, this.pos), 16);
  }

  // A character past ffff, such as an emoji, is written as two codes, a high surrogate and a low one.
  unicode(): string {
    const start = this.pos - 1;
    const code = this.hex();
    const name = `\\u${code.toString(16).padStart(4, "0")}`;
    if (code >= 0xdc00 && code <= 0xdfff) throw new JsonError(`${name} is a low surrogate with no high one before it`, start);
    if (code < 0xd800 || code > 0xdbff) return String.fromCodePoint(code);
    if (!this.text.startsWith("\\u", this.pos)) this.fail(`\\u and a low surrogate after ${name}`);
    this.pos++;
    const low = this.hex();
    if (low < 0xdc00 || low > 0xdfff) throw new JsonError(`expected a low surrogate after ${name}`, this.pos - 6);
    return String.fromCodePoint(0x10000 + (code - 0xd800) * 0x400 + (low - 0xdc00));
  }

  // The items of an array or the members of an object: read one, then a comma and another, up to the close.
  commas(close: string, read: () => void): void {
    if (++this.depth > MAX_DEPTH) throw new JsonError(`too deep: more than ${MAX_DEPTH} arrays and objects inside each other`, this.pos);
    this.pos++; // the [ or {
    this.space();
    if (this.text[this.pos] !== close) {
      for (;;) {
        read();
        this.space();
        if (this.text[this.pos] === close) break;
        if (this.text[this.pos] !== ",") this.fail(`, or ${close}`);
        this.pos++;
      }
    }
    this.pos++;
    this.depth--;
  }

  array(): Json[] {
    const items: Json[] = [];
    this.commas("]", () => items.push(this.value()));
    return items;
  }

  // A key and its :. A key that is there already is refused: parsers differ on which one wins.
  key(members: Map<string, Json>): string {
    this.space();
    if (this.text[this.pos] !== '"') this.fail("a key in double quotes");
    const start = this.pos;
    const key = this.string();
    if (members.has(key)) throw new JsonError(`duplicate key ${writeString(key)}`, start);
    this.space();
    if (this.text[this.pos] !== ":") this.fail(": after the key");
    this.pos++;
    return key;
  }

  object(): Map<string, Json> {
    const members = new Map<string, Json>(); // a Map keeps its keys in the order they came
    this.commas("}", () => members.set(this.key(members), this.value()));
    return members;
  }
}

// A float written the same way in both languages: the shortest digits that read back as the same float, with .0
// on a whole one, and an exponent when it is under 0.0001 or has more than 16 digits before the point.
function writeFloat(x: number): string {
  if (x === 0) return Object.is(x, -0) ? "-0.0" : "0.0";
  const [mantissa, e] = x.toExponential().split("e"); // 1234.5 is 1.2345e+3
  const exp = Number(e);
  const sign = x < 0 ? "-" : "";
  const digits = mantissa.replace(/[-.]/g, "");
  if (exp < -4 || exp >= 16) {
    const point = digits.length > 1 ? `${digits[0]}.${digits.slice(1)}` : digits;
    return `${sign}${point}e${exp < 0 ? "-" : "+"}${String(Math.abs(exp)).padStart(2, "0")}`;
  }
  if (exp < 0) return `${sign}0.${"0".repeat(-exp - 1)}${digits}`;
  const whole = digits.padEnd(exp + 1, "0");
  return `${sign}${whole.slice(0, exp + 1)}.${whole.slice(exp + 1) || "0"}`;
}

const SHORT = new Map([['"', '\\"'], ["\\", "\\\\"], ["\b", "\\b"], ["\f", "\\f"], ["\n", "\\n"], ["\r", "\\r"], ["\t", "\\t"]]);

// A string in double quotes, with an escape for each character JSON does not take as it is.
function writeString(text: string): string {
  let out = '"';
  for (const ch of text) out += SHORT.get(ch) ?? (ch < " " ? `\\u${ch.charCodeAt(0).toString(16).padStart(4, "0")}` : ch);
  return `${out}"`;
}

// The value as JSON again, on one line and with no spaces: parse it, and the same value comes back.
function write(value: Json): string {
  if (typeof value === "number") return writeFloat(value);
  if (typeof value === "string") return writeString(value);
  if (Array.isArray(value)) return `[${value.map(write).join(",")}]`;
  if (value instanceof Map) return `{${[...value].map(([key, item]) => `${writeString(key)}:${write(item)}`).join(",")}}`;
  return String(value); // null, true, false or an integer's digits
}

// The same, over many lines: each array item and each key on a line of its own, two spaces in for each level.
function pretty(value: Json, indent = ""): string {
  const inner = `${indent}  `;
  if (Array.isArray(value) && value.length) return `[\n${value.map((item) => inner + pretty(item, inner)).join(",\n")}\n${indent}]`;
  if (value instanceof Map && value.size) {
    const lines = [...value].map(([key, item]) => `${inner}${writeString(key)}: ${pretty(item, inner)}`);
    return `{\n${lines.join(",\n")}\n${indent}}`;
  }
  return write(value);
}

// The stack parser: the same grammar with no recursion. Each array or object being read waits on a stack of our
// own, so how deep a text may go is not set by the size of the language's call stack.
let mode = "recursive"; // which parser reads the text: recursive or stack
type Open = { value: Json[] | Map<string, Json>; close: string; key: string }; // an array or object being read

function parseWithStack(parser: Parser, event: (text: string) => void = () => {}): Json {
  const stack: Open[] = []; // the arrays and objects open, the innermost last
  for (;;) {
    parser.space();
    let value: Json;
    const ch = parser.text[parser.pos];
    if (ch === "[" || ch === "{") {
      if (stack.length === MAX_STACK) throw new JsonError(`too deep: more than ${MAX_STACK} arrays and objects inside each other`, parser.pos);
      const open: Open = ch === "[" ? { value: [], close: "]", key: "" } : { value: new Map(), close: "}", key: "" };
      event(ch);
      parser.pos++;
      parser.space();
      if (parser.text[parser.pos] !== open.close) {
        parser.depth = stack.push(open); // push gives the stack's new length
        if (open.value instanceof Map) open.key = parser.key(open.value);
        if (open.value instanceof Map) event(`key ${writeString(open.key)}`);
        continue;
      }
      parser.pos++;
      event(open.close);
      value = open.value;
    } else value = parser.scalar();
    if (!(value instanceof Map || Array.isArray(value))) event(write(value));
    // A value is read: it goes into the array or object on top of the stack, and each one that ends there is closed.
    for (;;) {
      const top = stack.at(-1);
      if (!top) {
        parser.space();
        if (parser.pos < parser.text.length) parser.fail("the end");
        return value;
      }
      if (top.value instanceof Map) top.value.set(top.key, value);
      else top.value.push(value);
      parser.space();
      if (parser.text[parser.pos] === ",") {
        parser.pos++;
        if (top.value instanceof Map) top.key = parser.key(top.value);
        if (top.value instanceof Map) event(`key ${writeString(top.key)}`);
        break;
      }
      if (parser.text[parser.pos] !== top.close) parser.fail(`, or ${top.close}`);
      parser.pos++;
      event(top.close);
      stack.pop();
      parser.depth = stack.length;
      value = top.value;
    }
  }
}

const MAX_STACK = 100000; // arrays and objects inside each other, for the stack parser: a limit we choose

// write and pretty with no recursion: a list of work to do, where a string is text to add and a pair is a value
// to write at an indent. An array or object puts its parts on the list, the last one first, so the first comes off.
function writeWithStack(value: Json, many: boolean): string {
  let out = "";
  const work: (string | [Json, string])[] = [[value, ""]];
  while (work.length) {
    const part = work.pop()!;
    if (typeof part === "string") {
      out += part;
      continue;
    }
    const [item, indent] = part;
    const inner = many ? `${indent}  ` : "";
    const line = many ? "\n" : "";
    let entries: [string, Json][] = [];
    if (Array.isArray(item)) entries = item.map((v) => ["", v]);
    if (item instanceof Map) entries = [...item].map(([k, v]) => [writeString(k) + (many ? ": " : ":"), v]);
    if (!entries.length) {
      out += write(item);
      continue;
    }
    out += Array.isArray(item) ? "[" : "{";
    work.push(line + indent + (Array.isArray(item) ? "]" : "}"));
    for (let i = entries.length - 1; i >= 0; i--) work.push([entries[i][1], inner], (i ? "," : "") + line + inner + entries[i][0]);
  }
  return out;
}

// Where the error is, and what is wrong there.
function report(text: string, error: JsonError): void {
  const before = text.slice(0, error.pos);
  const line = before.split("\n").length;
  const column = [...before.slice(before.lastIndexOf("\n") + 1)].length + 1; // a column counts characters: an emoji is one
  console.log(`error at line ${line}, column ${column}: ${error.message}`);
  // The line itself, cut to 30 characters on each side of the error, and a ^ under the place.
  const chars = [...text.split("\n")[line - 1]].map((ch) => (ch < " " ? " " : ch));
  const from = Math.max(0, column - 31);
  console.log(`  ${chars.slice(from, column + 30).join("")}`);
  console.log(`  ${" ".repeat(column - 1 - from)}^`);
}

// Read a text, and say what value it holds or what is wrong with it. Returns false when an array or object is
// still open at the end of the text, and more lines may end it.
function answer(text: string, how: string, more: boolean): boolean {
  const parser = new Parser(text);
  try {
    const events = how === "events" ? (e: string) => console.log(e) : undefined;
    const value = mode === "stack" || events ? parseWithStack(parser, events) : parser.parse(); // events come from the stack parser
    console.log(mode === "stack" || how === "events" ? writeWithStack(value, how === "pretty") : how === "pretty" ? pretty(value) : write(value));
  } catch (error) {
    if (!(error instanceof JsonError)) throw error;
    if (more && how !== "events" && parser.depth > 0 && error.pos === text.length) return false; // events reads one line
    report(text, error);
  }
  return true;
}

// deep 3 reads [[[]]]: a quick way to try the limit.
function deep(rest: string): void {
  if (!/^[1-9][0-9]{0,6}$/.test(rest) || Number(rest) > 1000000) return console.log("usage: deep <n>, with n from 1 to 1000000");
  const parser = new Parser("[".repeat(Number(rest)) + "]".repeat(Number(rest)));
  try {
    if (mode === "stack") parseWithStack(parser);
    else parser.parse();
    console.log(`read ${rest} arrays inside each other`);
  } catch (error) {
    if (!(error instanceof JsonError)) throw error;
    report(parser.text, error);
  }
}

const HELP = [
  "<json>                read a JSON value and write it back on one line",
  "pretty <json>         write it back over many lines",
  "deep <n>              read n arrays inside each other",
  "mode stack|recursive  which parser reads: with a stack, or by recursion",
  "events <json>         what the stack parser sees, one line each",
  "help                  this list",
  "exit                  stop jp",
];

// A command, such as help: true when the line was one.
function command(word: string, rest: string): boolean {
  if (word === "help") for (const line of HELP) console.log(line);
  else if (word === "deep") deep(rest);
  else if (word === "mode") {
    if (rest === "stack" || rest === "recursive") mode = rest;
    console.log(`mode: ${mode}`);
  }
  else return false;
  return true;
}

// The prompt: read a line, answer it, and again, until exit or the end of the input.
// A line that leaves an array or object open waits for more lines, and an empty line ends it.
function repl(): void {
  const ask = (more: boolean) => process.stdin.isTTY && process.stdout.write(more ? "...> " : "jp> ");
  let pending = ""; // the lines of a value not ended yet
  let how = "show";
  ask(false);
  createInterface({ input: process.stdin }).on("line", (line) => {
    const [word] = line.trim().split(/\s+/);
    const rest = line.trim().slice(word.length).trim();
    if (!pending && word === "exit") process.exit(0);
    if (!pending && (!word || command(word, rest))) return ask(false);
    if (!pending) how = word === "pretty" || word === "events" ? word : "show";
    const text = pending ? `${pending}\n${line}` : how === "show" ? line : rest;
    pending = answer(text, how, line.trim() !== "") ? "" : text;
    ask(pending !== "");
  });
}

repl();
