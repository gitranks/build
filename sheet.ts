// sheet: a spreadsheet engine, written from nothing, with no library.
// You type a command, such as set B1 =A1*2, and it answers. Start it with: node sheet.ts
import * as fs from "node:fs";
import { createInterface } from "node:readline";

// The commands sheet knows, as help shows them.
const HELP = [
  "set <cell> <input>  a number, a text or a =formula",
  "get <cell>          what the cell holds",
  "show                the grid",
  "tokens <formula>    the tokens of a formula",
  "tree <formula>      the tree of a formula",
  "deps <cell>         what it reads, and what reads it",
  "copy <from> <to>    copy a cell: its references move",
  "save <file>         write the cells to a file",
  "load <file>         read them back",
  "insert row <n>      or insert column <letters>",
  "delete row <n>      or delete column <letters>",
  "help                this list",
  "exit                stop sheet",
];

// An input sheet does not take: it says why and goes on.
class Refused extends Error {}
// An error value, such as #DIV/0: a formula that meets one stops with it.
class Err extends Error {}
type Tree = any[]; // a formula read into a tree, such as ["+", ["num", 1], ["cell", "A1"]]
type Value = number | string | Err;
type Cell = { input: string; value?: Value; tree?: Tree; reads: string[] };

// Every cell that holds something, under its address.
const cells = new Map<string, Cell>();
// The dependency graph: for each cell, the formula cells that read it.
const readBy = new Map<string, Set<string>>();
const count = (n: number, what: string) => `${n} ${what}${n === 1 ? "" : "s"}`;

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
// Addresses in the grid's order: row by row, left to right.
const inOrder = (keys: string[]) => keys.sort((a, b) => place(a)![1] - place(b)![1] || place(a)![0] - place(b)![0]);

// 7 or -2.5 is a number (15 digits at most before the point); any other input is text.
function valueOf(input: string): Value {
  return /^-?[0-9]{1,15}(\.[0-9]+)?$/.test(input) ? Number(input) : input;
}
// A value as shown: a whole number as it is, any other at 4 decimals, a half rounded away from zero.
function show(value: Value): string {
  if (value instanceof Err) return value.message;
  if (typeof value === "string") return value;
  let whole = Math.floor(Math.abs(value));
  let part = Math.floor((Math.abs(value) - whole) * 10000 + 0.5); // the 4 decimals, as a whole number
  if (part === 10000) [whole, part] = [whole + 1, 0];
  const sign = value < 0 && whole + part > 0 ? "-" : "";
  return sign + whole + (part ? "." + String(part).padStart(4, "0").replace(/0+$/, "") : "");
}

// The tokenizer: numbers, cells such as $B$2, names such as SUM, and symbols.
function tokenize(formula: string): string[] {
  const tokens: string[] = [];
  const pieces = /([0-9]{1,15}(?:\.[0-9]+)?|\$?[A-Z]+\$?[0-9]+|[A-Z]+|#REF|<=|>=|<>|[-+*/(),:=<>])|(\S)/gu;
  for (const [, token, other] of formula.toUpperCase().matchAll(pieces)) {
    if (other) throw new Refused(`a formula can not hold ${other}`);
    tokens.push(token);
  }
  if (tokens.length > 200) throw new Refused("a formula holds 200 tokens at most");
  return tokens;
}

// The parser makes a tree, with a level for each kind of operator, the loosest first.
const LEVELS = [["=", "<>", "<=", ">=", "<", ">"], ["+", "-"], ["*", "/"]]; // a comparison gives 1 or 0
// It takes the tokens from the front of the list.
function parse(tokens: string[]): Tree {
  const expect = (symbol: string) => {
    const token = tokens.shift() ?? "the end";
    if (token !== symbol) throw new Refused(`expected ${symbol} but found ${token}`);
  };
  function level(n: number): Tree {
    if (n === LEVELS.length) return atom();
    let tree = level(n + 1);
    while (LEVELS[n].includes(tokens[0])) tree = [tokens.shift(), tree, level(n + 1)];
    return tree;
  }
  function atom(): Tree {
    const token = tokens.shift() ?? "the end";
    if (/^[0-9]/.test(token)) return ["num", Number(token)];
    if (token === "-") return ["neg", atom()];
    if (/[0-9]$/.test(token) && tokens[0] === ":") {
      tokens.shift();
      return ["range", cellOf(token), cellOf(tokens.shift())];
    }
    if (/[0-9]$/.test(token)) return ["cell", cellOf(token)];
    if (/^[A-Z]+$/.test(token) && tokens[0] !== "(") return ["name", token];
    if (/^[A-Z]+$/.test(token)) {
      const tree: Tree = ["call", token]; // a function and its arguments: SUM(A1, 7)
      expect("(");
      if (tokens[0] !== ")") tree.push(level(0));
      while (tokens[0] === ",") {
        tokens.shift();
        tree.push(level(0));
      }
      expect(")");
      return tree;
    }
    if (token === "#REF") return ["error", token];
    if (token !== "(") throw new Refused(`expected a value but found ${token}`);
    const tree = level(0);
    expect(")");
    return tree;
  }
  const tree = level(0);
  if (tokens.length) throw new Refused(`unexpected ${tokens[0]} after the formula`);
  return tree;
}
// A tree as text, each operator first: (+ 1 (* 2 3)).
const shape = (t: Tree): string => (t[0] === "num" ? show(t[1]) : `(${t.map((x) => (Array.isArray(x) ? shape(x) : x)).join(" ")})`);
// Work out a tree's number. An error is thrown, and stops it.
function evaluate(tree: Tree): number {
  const [kind, a, b] = tree;
  if (kind === "num") return a;
  if (kind === "neg") return -evaluate(a);
  if (kind === "cell") return numberIn(a);
  if (kind === "call") return call(a, tree.slice(2));
  if (kind === "name") throw new Err("#NAME");
  if (kind === "range") throw new Err("#VALUE"); // a range is for a function, such as SUM(A1:A3)
  if (kind === "error") throw new Err(a);
  const [x, y] = [evaluate(a), evaluate(b)];
  const compared = { "=": x === y, "<>": x !== y, "<": x < y, ">": x > y, "<=": x <= y, ">=": x >= y }[kind as string];
  if (compared !== undefined) return Number(compared);
  if (kind === "/" && y === 0) throw new Err("#DIV/0");
  return kind === "+" ? x + y : kind === "-" ? x - y : kind === "*" ? x * y : x / y;
}
// A formula's value: its number, or its error. A number too big to keep every digit is #NUM.
function compute(tree: Tree): Value {
  try {
    const n = evaluate(tree);
    return Number.isFinite(n) && Math.abs(n) < 1e15 ? n : new Err("#NUM");
  } catch (error) {
    if (error instanceof Err) return error;
    throw error;
  }
}
// A cell's number for a formula: empty is 0, a text is #VALUE, an error goes on.
function numberIn(key: string): number {
  const v = value(key);
  if (v instanceof Err) throw v;
  if (typeof v === "string") throw new Err("#VALUE");
  return v ?? 0;
}

// The cells of a range such as A1:B3, row by row: 10000 at most.
function area(from: string, to: string): string[] {
  const [[c1, r1], [c2, r2]] = [place(from)!, place(to)!];
  if ((Math.abs(c1 - c2) + 1) * (Math.abs(r1 - r2) + 1) > 10000) throw new Refused("a range holds 10000 cells at most");
  const keys: string[] = [];
  for (let r = Math.min(r1, r2); r <= Math.max(r1, r2); r++)
    for (let c = Math.min(c1, c2); c <= Math.max(c1, c2); c++) keys.push(letters(c) + r);
  return keys;
}

const FUNCTIONS = ["SUM", "MIN", "MAX", "AVERAGE", "COUNT", "IF"];

// A function's number, from its arguments.
// In a range, empty cells and texts are left out.
function call(name: string, args: Tree[]): number {
  if (!FUNCTIONS.includes(name)) throw new Err("#NAME");
  if (name === "IF" && args.length !== 3) throw new Err("#VALUE");
  if (name === "IF") return evaluate(args[0]) !== 0 ? evaluate(args[1]) : evaluate(args[2]); // only the one it picks
  const numbers: number[] = [];
  for (const arg of args) {
    if (arg[0] !== "range") numbers.push(evaluate(arg));
    else
      for (const key of area(arg[1], arg[2])) {
        const v = value(key);
        if (v instanceof Err) throw v;
        if (typeof v === "number") numbers.push(v);
      }
  }
  let total = 0;
  for (const n of numbers) total += n; // one at a time, from the first, in both languages
  if (name === "SUM") return total;
  if (name === "COUNT") return numbers.length;
  if (name === "AVERAGE" && !numbers.length) throw new Err("#DIV/0");
  if (name === "AVERAGE") return total / numbers.length;
  if (!numbers.length) return 0;
  return numbers.reduce((a, b) => (name === "MIN" ? Math.min(a, b) : Math.max(a, b)));
}

// The cells a tree reads, each once.
function readsOf(tree: Tree): string[] {
  if (tree[0] === "cell") return [tree[1]];
  if (tree[0] === "range") return area(tree[1], tree[2]);
  return [...new Set(tree.filter(Array.isArray).flatMap(readsOf))];
}
// Add a cell's reads to the graph (on), or take them away (off).
function link(key: string, on: boolean): void {
  for (const read of cells.get(key)?.reads ?? []) {
    const by = readBy.get(read) ?? new Set<string>();
    readBy.set(read, by);
    if (on) by.add(key);
    else by.delete(key);
  }
}

const CYCLE = new Err("#CYCLE"); // the value of every cell on a cycle, or reading one

// Recalculate the cells a change reaches, each after the cells it reads: Kahn's topological order.
function recalculate(start: string[]): string[] {
  const reach = new Set(start);
  for (const key of reach) for (const by of readBy.get(key) ?? []) reach.add(by);
  const waiting = new Map<string, number>(); // for each cell, how many of the cells it reads are not worked out yet
  for (const key of reach) waiting.set(key, (cells.get(key)?.reads ?? []).filter((read) => reach.has(read)).length);
  const ready = inOrder([...reach].filter((key) => waiting.get(key) === 0));
  const done: string[] = [];
  for (const key of ready) {
    const cell = cells.get(key);
    // A cell that reads a #CYCLE is #CYCLE too, so its value never hangs on the order cells were set in.
    if (cell?.tree) cell.value = cell.reads.some((read) => cells.get(read)?.value === CYCLE) ? CYCLE : compute(cell.tree);
    if (cell?.tree) done.push(key);
    for (const by of inOrder([...(readBy.get(key) ?? [])])) {
      waiting.set(by, waiting.get(by)! - 1);
      if (waiting.get(by) === 0) ready.push(by);
    }
  }
  const lines = done.length ? [`recalculated ${count(done.length, "cell")}: ${done.join(" ")}`] : [];
  // A cell still waiting is on a cycle, or reads one: #CYCLE.
  const left = inOrder([...reach].filter((key) => waiting.get(key)! > 0));
  if (!left.length) return lines;
  for (const key of left) cells.get(key)!.value = CYCLE;
  // Walk along cells that wait until one comes again: that is a cycle.
  const path = [left[0]];
  for (;;) {
    const next = cells.get(path.at(-1)!)!.reads.find((read) => waiting.get(read)! > 0)!;
    const at = path.indexOf(next);
    path.push(next);
    if (at >= 0) return [...lines, `cycle: ${path.slice(at).join(" -> ")}`];
  }
}

// A cell's value, or undefined when it is empty.
function value(key: string): Value | undefined {
  const cell = cells.get(key);
  if (cell?.tree && cell.value === undefined) cell.value = compute(cell.tree);
  return cell?.value;
}

// A cell as get says it.
function line(key: string): string {
  const cell = cells.get(key);
  const [column, row] = place(key)!;
  if (!cell) return `${key} is empty: column ${column}, row ${row}`;
  return `${key} = ${show(value(key)!)}${cell.tree ? `, from ${cell.input}` : ""}`;
}

// Put an input in a cell, and say what the cell holds now.
function put(key: string, input: string): string {
  store(key, input);
  const lines = recalculate([key]);
  return [line(key), ...lines].join("\n");
}
// Keep an input in a cell, its tree and its reads. A bad formula is refused first.
function store(key: string, input: string): void {
  const tokens = input.startsWith("=") ? tokenize(input.slice(1)) : undefined;
  if (tokens) input = "=" + tokens.join(""); // written the one way sheet keeps it: =A1*2
  const tree = tokens && parse(tokens);
  const reads = tree ? readsOf(tree) : [];
  link(key, false);
  cells.set(key, { input, value: tree ? undefined : valueOf(input), tree, reads });
  link(key, true);
}

// The letters of a column: 1 is A, 26 is Z, 27 is AA.
function letters(column: number): string {
  let text = "";
  for (let n = column; n > 0; n = Math.floor((n - 1) / 26)) text = String.fromCharCode(65 + ((n - 1) % 26)) + text;
  return text;
}
// The grid as a text table of the rows and columns in use. Numbers go right, texts left.
function grid(): string {
  if (!cells.size) return "the sheet is empty";
  const places = [...cells.keys()].map((key) => place(key)!);
  const columns = [...new Set(places.map((p) => p[0]))].sort((a, b) => a - b);
  const rows = [...new Set(places.map((p) => p[1]))].sort((a, b) => a - b);
  const text = (c: number, r: number) => (cells.has(letters(c) + r) ? show(value(letters(c) + r)!) : "");
  const widths = columns.map((c) => Math.max(letters(c).length, ...rows.map((r) => [...text(c, r)].length)));
  const pad = (s: string, width: number, right: boolean) => {
    const space = " ".repeat(width - [...s].length);
    return right ? space + s : s + space;
  };
  const label = String(rows.at(-1)).length;
  const lines = [" ".repeat(label) + columns.map((c, i) => "  " + pad(letters(c), widths[i], true)).join("")];
  for (const r of rows) {
    const right = (c: number) => typeof value(letters(c) + r) !== "string";
    lines.push(pad(String(r), label, true) + columns.map((c, i) => "  " + pad(text(c, r), widths[i], right(c))).join(""));
  }
  return lines.map((line) => line.trimEnd()).join("\n");
}

// Rewrite each reference, a cell or a range from a to b, with change.
function rewrite(input: string, change: (a: string, b: string) => string): string {
  if (!input.startsWith("=")) return input;
  return input.replace(/(\$?[A-Z]+\$?[0-9]+)(?::(\$?[A-Z]+\$?[0-9]+))?/g, (all, a, b) => change(a, b ?? a));
}
// A reference at a new place, its $ kept; #REF when off the sheet.
function moved(cell: string, column: number, row: number): string {
  return column < 1 || row < 1 ? "#REF" : cell.replace(/[A-Z]+(\$?)[0-9]+/, (all, fix) => letters(column) + fix + row);
}
// A range from its two new ends: when one is gone, it is gone.
const both = (a: string, b: string) => (a === "#REF" || b === "#REF" ? "#REF" : a === b ? a : `${a}:${b}`);

// Copy a cell. A reference moves as far as the copy does, except a part with $.
function copy(from: string, to: string): string {
  const cell = cells.get(from);
  if (!cell) throw new Refused(`${from} is empty`);
  const [[c1, r1], [c2, r2]] = [place(from)!, place(to)!];
  const shift = (a: string) => {
    const [c, r] = place(a)!;
    return moved(a, a.startsWith("$") ? c : c + c2 - c1, /[A-Z]\$/.test(a) ? r : r + r2 - r1);
  };
  return put(to, rewrite(cell.input, (a, b) => both(shift(a), shift(b))));
}

// Write each cell to a file: its address, a space, and what was typed.
function save(file: string): string {
  if (!cells.size) throw new Refused("the sheet is empty");
  const keys = inOrder([...cells.keys()]);
  onFile(file, () => fs.writeFileSync(file, keys.map((key) => `${key} ${cells.get(key)!.input}\n`).join("")));
  return `saved ${count(keys.length, "cell")} to ${file}`;
}
// Run a file action: a file that can not be written or read is refused, not a crash.
function onFile<T>(file: string, action: () => T): T {
  try {
    return action();
  } catch {
    throw new Refused(`can not use the file ${file}`);
  }
}

// Read the cells back from a file, in place of the sheet.
function load(file: string): string {
  if (!fs.existsSync(file)) throw new Refused(`there is no file ${file}`);
  const content = onFile(file, () => new TextDecoder("utf-8", { fatal: true }).decode(fs.readFileSync(file)));
  const inputs = new Map<string, string>();
  for (const text of content.split(/\r?\n/)) {
    const [key, ...words] = text.split(" ");
    if (text.trim()) inputs.set(cellOf(key), words.join(" "));
  }
  if (!inputs.size) throw new Refused(`${file} holds no cells`);
  return [`loaded ${count(inputs.size, "cell")} from ${file}`, ...fill(inputs)].join("\n");
}
// Put these inputs in place of every cell, and recalculate them all. A bad formula is refused first.
function fill(inputs: Map<string, string>): string[] {
  for (const input of inputs.values()) if (input.startsWith("=")) readsOf(parse(tokenize(input.slice(1))));
  cells.clear();
  readBy.clear();
  for (const [key, input] of inputs) store(key, input);
  return recalculate([...cells.keys()]);
}

// Insert (by 1) or delete (by -1) row or column n (axis 1 or 0): the cells after it move, and references too.
function move(axis: number, n: number, by: number): string {
  // A reference from a to b, as a range (a cell is a range of one): its low end moves when after n, its high end
  // when at n or after. So a range grows or shrinks, and is gone when all of it is deleted.
  const change = (a: string, b: string) => {
    const [pa, pb] = [place(a)!, place(b)!];
    const [low, high] = pa[axis] <= pb[axis] ? [pa, pb] : [pb, pa];
    if (low[axis] > n || (by > 0 && low[axis] === n)) low[axis] += by;
    if (high[axis] >= n) high[axis] += by;
    return low[axis] > high[axis] ? "#REF" : both(moved(a, pa[0], pa[1]), moved(b, pb[0], pb[1]));
  };
  const lines = [`${by > 0 ? "inserted" : "deleted"} ${axis ? `row ${n}` : `column ${letters(n)}`}`];
  const inputs = new Map<string, string>();
  for (const key of inOrder([...cells.keys()])) {
    const p = place(key)!;
    if (by < 0 && p[axis] === n) continue; // a cell of the deleted row goes
    if (p[axis] > n || (by > 0 && p[axis] === n)) p[axis] += by;
    const to = cellOf(letters(p[0]) + p[1]); // refused when it would go past the sheet's last row
    const input = rewrite(cells.get(key)!.input, change);
    if (input !== cells.get(key)!.input) lines.push(`${key} ${cells.get(key)!.input} is now ${to} ${input}`);
    inputs.set(to, input);
  }
  return [...lines, ...fill(inputs)].join("\n");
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
  if (name === "show") return grid();
  const formula = [first, ...rest].join(" ").replace(/^=/, ""); // the formula after the command, with no =
  if (name === "tokens" && !first) return "usage: tokens <formula>, such as tokens =1+2*3";
  if (name === "tokens") return tokenize(formula).map((token) => `[${token}]`).join(" ");
  if (name === "tree") return shape(parse(tokenize(formula)));
  if (name === "deps") {
    const key = cellOf(first);
    const list = (keys: Iterable<string> = []) => inOrder([...keys]).join(" ") || "nothing";
    return `${key} reads: ${list(cells.get(key)?.reads)}\n${key} is read by: ${list(readBy.get(key))}`;
  }
  if (name === "copy") return copy(cellOf(first), cellOf(rest[0]));
  if (name === "save" && !first) return "usage: save <file>, such as save book.sheet";
  if (name === "save") return save(first);
  if (name === "load" && !first) return "usage: load <file>, such as load book.sheet";
  if (name === "load") return load(first);
  if ((name === "insert" || name === "delete") && (first === "row" || first === "column")) {
    const word = rest.length === 1 ? rest[0].toUpperCase() : "";
    const at = /^([0-9]+|[A-Z]+)$/.test(word) ? place(first === "row" ? `A${word}` : `${word}1`) : undefined;
    if (!at) return `usage: ${name} row <n> or ${name} column <letters>, such as ${name} column B`;
    return first === "row" ? move(1, at[1], name === "insert" ? 1 : -1) : move(0, at[0], name === "insert" ? 1 : -1);
  }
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
