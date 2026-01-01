// jp: a JSON parser written from nothing, with no library and without the JSON reader that comes with the language.
// Type a line of JSON, such as [1, "two", true], and jp writes back the value it read. Start it with: node jp.ts
import { createInterface } from "node:readline";

// A value jp reads: each kind of JSON value is one type of the language.
type Json = null | boolean | bigint; // an integer is a bigint: exact, however long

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

// Reads one JSON text by recursive descent: one method for each kind of value, and value() picks which.
class Parser {
  pos = 0; // where the parser is in the text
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

  // -? (0 | 1-9 digits*)
  number(): Json {
    const start = this.pos;
    if (this.text[this.pos] === "-") this.pos++;
    if (this.text[this.pos] === "0") {
      this.pos++;
      if (isDigit(this.text[this.pos])) throw new JsonError("a number can not start with 0 and another digit", this.pos);
    } else this.digits();
    const text = this.text.slice(start, this.pos);
    return BigInt(text);
  }
}

// The value as JSON again, on one line and with no spaces: parse it, and the same value comes back.
function write(value: Json): string {
  return String(value); // null, true, false or an integer's digits
}

// Where the error is, and what is wrong there.
function report(text: string, error: JsonError): void {
  const column = [...text.slice(0, error.pos)].length + 1; // a column counts characters: an emoji is one
  console.log(`error at column ${column}: ${error.message}`);
}

// Read a text, and say what value it holds or what is wrong with it.
function answer(text: string): void {
  try {
    console.log(write(new Parser(text).parse()));
  } catch (error) {
    if (!(error instanceof JsonError)) throw error;
    report(text, error);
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
