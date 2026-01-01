// tpl: a template engine written from nothing, with no library and no template feature of the language.
// It fills a page with data from a JSON file. Start it with: node tpl.ts
import { readFileSync } from "node:fs";
import { createInterface } from "node:readline";

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
type Data = { [key: string]: Json };
type Value = Json | undefined; // undefined: a name the data does not have
type Token = { kind: "text" | "var" | "tag"; text: string; where: string };
type Filter = { name: string; arg: string };
type Expr = { path: string[]; filters: Filter[]; where: string };
type Node =
  | { kind: "text"; text: string }
  | { kind: "var"; e: Expr }
  | { kind: "if"; e: Expr; yes: Node[]; no: Node[] }
  | { kind: "for"; name: string; e: Expr; body: Node[] }
  | { kind: "include"; file: string; where: string }

// A mistake in a page or a file: tpl prints it and waits for the next command.
class TplError extends Error {}
function fail(message: string, where = ""): never {
  throw new TplError(where ? `${where}: ${message}` : message);
}

let strict = true; // a missing name is an error; with strict off it prints nothing
const MAX_DEPTH = 10; // includes inside includes

// Split a page into text, {{ }} and {% %}. A - inside the braces takes the white space beside it away.
function tokenize(file: string, src: string): Token[] {
  const tokens: Token[] = [];
  const where = (at: number) => {
    const lines = src.slice(0, at).split("\n");
    return `${file}, line ${lines.length}, column ${[...lines[lines.length - 1]].length + 1}`;
  };
  let at = 0;
  let trim = false;
  while (at < src.length) {
    const open = /\{\{|\{%/g;
    open.lastIndex = at;
    const start = open.exec(src)?.index ?? src.length;
    let text = src.slice(at, start);
    if (trim) {
      const kept = text.replace(/^[ \t\r\n]+/, "");
      at += text.length - kept.length; // the text starts after it
      text = kept;
    }
    if (src[start + 2] === "-") text = text.replace(/[ \t\r\n]+$/, "");
    if (text) tokens.push({ kind: "text", text, where: where(at) });
    if (start === src.length) break;
    const close = src[start + 1] === "{" ? "}}" : "%}";
    const end = src.indexOf(close, start + 2);
    if (end < 0) fail(`${src.slice(start, start + 2)} is never closed with ${close}`, where(start));
    const inner = src.slice(start + 2, end);
    trim = inner.endsWith("-");
    tokens.push({ kind: close === "}}" ? "var" : "tag", text: inner.replace(/^-|-$/g, "").trim(), where: where(start) });
    at = end + 2;
  }
  return tokens;
}

// A name, such as user.name or items.0, then filters, such as | upper or | default("you").
function expr(text: string, where: string): Expr {
  const m = /^([A-Za-z_]\w*(?:\.\w+)*)((?: *\| *\w+(?:\( *(?:"[^"]*"|'[^']*') *\))?)*)$/.exec(text);
  if (!m) return fail(`expected a name such as user.name, found "${text}"`, where);
  const filters = [...m[2].matchAll(/\| *(\w+)(?:\( *(?:"([^"]*)"|'([^']*)') *\))?/g)];
  for (const f of filters) if (!Object.hasOwn(FILTERS, f[1])) fail(`unknown filter: ${f[1]}`, where);
  return { path: m[1].split("."), filters: filters.map((f) => ({ name: f[1], arg: f[2] ?? f[3] ?? "" })), where };
}

// Turn the tokens into a tree: an if or a for holds the nodes up to its end tag.
function parse(tokens: Token[]): Node[] {
  let i = 0;
  function block(ends: string[], opener?: Token): [Node[], string] {
    const nodes: Node[] = [];
    while (i < tokens.length) {
      const t = tokens[i++];
      const [word = "", ...rest] = t.text.split(/\s+/);
      if (t.kind === "text") nodes.push({ kind: "text", text: t.text });
      else if (t.kind === "var") nodes.push({ kind: "var", e: expr(t.text, t.where) });
      else if (ends.includes(word)) return [nodes, word];
      else if (word === "if") {
        const e = expr(rest.join(" "), t.where);
        const [yes, end] = block(["else", "endif"], t);
        nodes.push({ kind: "if", e, yes, no: end === "else" ? block(["endif"], t)[0] : [] });
      } else if (word === "for" && /^[A-Za-z_]\w*$/.test(rest[0] ?? "") && rest[1] === "in") {
        const e = expr(rest.slice(2).join(" "), t.where);
        nodes.push({ kind: "for", name: rest[0], e, body: block(["endfor"], t)[0] });
      } else if (word === "include" && /^"[^"]+"$/.test(rest.join(" "))) {
        nodes.push({ kind: "include", file: rest.join(" ").slice(1, -1), where: t.where });
      } else if (["else", "endif", "endfor"].includes(word)) {
        fail(`${word} without ${word === "endfor" ? "for" : "if"}`, t.where);
      } else fail(`unknown tag: ${t.text}`, t.where);
    }
    if (opener) fail(`${opener.text.split(/\s+/)[0]} is never closed with ${ends[ends.length - 1]}`, opener.where);
    return [nodes, ""];
  }
  return block([])[0];
}

function read(file: string, where = ""): string {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return fail(`no file ${file}`, where);
  }
}
function load(file: string, where = "", depth = 0): Node[] {
  if (depth > MAX_DEPTH) fail(`includes go deeper than ${MAX_DEPTH}: does a page include itself?`, where);
  return parse(tokenize(file, read(file, where)));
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

// Follow a name through the data: user.name, or items.0 for a list's first item. Only keys the data really has.
function get(data: Value, path: string[]): Value {
  for (const key of path) {
    if (Array.isArray(data) && /^[0-9]+$/.test(key)) data = data[Number(key)];
    else if (data && typeof data === "object" && !Array.isArray(data) && Object.hasOwn(data, key)) data = data[key];
    else return undefined;
  }
  return data;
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

// The five signs that mean something in HTML, each as an entity.
const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#x27;" };
const escape = (text: string) => text.replace(/[&<>"']/g, (ch) => ESCAPES[ch]);

const FILTERS: Record<string, (v: Value, arg: string) => Value> = {
  upper: (v) => show(v).toUpperCase(),
  lower: (v) => show(v).toLowerCase(),
  length: (v) => (Array.isArray(v) ? v.length : [...show(v)].length),
  default: (v, arg) => (v == null || v === "" ? arg : v),
  join: (v, arg) => (Array.isArray(v) ? v.map(show).join(arg) : show(v)),
  safe: (v) => v,
};

// In an if: false, null, a missing name, 0, "", [] and {} are false, all else true.
function truthy(v: Value): boolean {
  if (v && typeof v === "object") return Object.keys(v).length > 0;
  return v !== undefined && v !== null && v !== false && v !== 0 && v !== "";
}

// A missing name skips all filters but default.
const filter = (name: string, v: Value, arg: string) => (v === undefined && name !== "default" ? v : FILTERS[name](v, arg));
const evaluate = (e: Expr, data: Data) => e.filters.reduce((v, f) => filter(f.name, v, f.arg), get(data, e.path));
function need(v: Value, name: string, where: string): Value {
  if (v === undefined && strict) fail(`no value for ${name}`, where);
  return v;
}
const print = (v: Value, safe: boolean) => (safe ? show(v) : escape(show(v)));
const isSafe = (e: Expr) => e.filters.some((f) => f.name === "safe");

// The data inside a for: the data, the item under its name, and loop.index, loop.first and loop.last.
function scopes(list: Value, name: string, data: Data, where: string): Data[] {
  if (list == null) return [];
  if (!Array.isArray(list)) fail("for needs a list", where);
  return list.map((item, k) => ({ ...data, [name]: item, loop: { index: k + 1, first: k === 0, last: k === list.length - 1 } }));
}

let visits = 0; // the nodes the renderer looked at, to decide what to do with each

// The tree walker: do what each node says.
function render(nodes: Node[], data: Data, depth = 0): string {
  let out = "";
  for (const n of nodes) {
    visits++;
    if (n.kind === "text") out += n.text;
    else if (n.kind === "var") out += print(need(evaluate(n.e, data), n.e.path.join("."), n.e.where), isSafe(n.e));
    else if (n.kind === "if") out += render(truthy(evaluate(n.e, data)) ? n.yes : n.no, data, depth);
    else if (n.kind === "for") {
      const list = need(evaluate(n.e, data), n.e.path.join("."), n.e.where);
      for (const scope of scopes(list, n.name, data, n.e.where)) out += render(n.body, scope, depth);
    } else out += render(load(n.file, n.where, depth + 1), data, depth + 1);
  }
  return out;
}

// The compiler: write, once, the code of a function that renders the page, then run it each time.
// A literal for the code, by JSON.stringify: every quote, backslash and line end escaped.
const lit = (text: string) => JSON.stringify(text);
const genExpr = (e: Expr, d: number) =>
  e.filters.reduce((code, f) => `h.filter(${lit(f.name)}, ${code}, ${lit(f.arg)})`, `h.get(d${d}, [${e.path.map(lit).join(", ")}])`);
const genNeed = (e: Expr, d: number) => `h.need(${genExpr(e, d)}, ${lit(e.path.join("."))}, ${lit(e.where)})`;
function gen(nodes: Node[], d: number, depth = 0): string {
  let code = "";
  for (const n of nodes) {
    visits++;
    if (n.kind === "text") code += `out += ${lit(n.text)};\n`;
    else if (n.kind === "var") code += `out += h.print(${genNeed(n.e, d)}, ${isSafe(n.e)});\n`;
    else if (n.kind === "if") code += `if (h.truthy(${genExpr(n.e, d)})) {\n${gen(n.yes, d, depth)}} else {\n${gen(n.no, d, depth)}}\n`;
    else if (n.kind === "for") {
      code += `for (const d${d + 1} of h.scopes(${genNeed(n.e, d)}, ${lit(n.name)}, d${d}, ${lit(n.e.where)})) {\n`;
      code += `${gen(n.body, d + 1, depth)}}\n`;
    } else code += gen(load(n.file, n.where, depth + 1), d, depth + 1); // an include's code goes in whole
  }
  return code;
}
type Compiled = (data: Data, h: typeof helpers) => string;
function compile(nodes: Node[]): Compiled {
  const code = `let out = "";\n${gen(nodes, 0)}return out;`;
  try {
    return new Function("d0", "h", code) as Compiled;
  } catch (e) {
    return fail(`the code tpl wrote does not run: ${(e as Error).name}`);
  }
}
const helpers = { get, filter, need, print, truthy, scopes }; // what the code may call
let mode = "walk";

const HELP = [
  "render <page> [data]   fill the page with a JSON file of data",
  "tokens <page>          the pieces of the page",
  "tree <page>            the tree of the page",
  "strict on|off          a missing name: an error, or nothing",
  "code <page>            the code of the page",
  "mode walk|compile      how render works",
  "compare <page> [data]  do both ways render the same?",
  "count <page> [data]    the nodes looked at in 100 renders",
  "help                   this list",
  "exit                   stop tpl",
];

// The tree, a node a line, what an if or a for holds moved two spaces in.
const exprText = (e: Expr) => [e.path.join("."), ...e.filters.map((f) => (f.arg ? `${f.name}("${f.arg}")` : f.name))].join(" | ");
function tree(nodes: Node[], indent = ""): string[] {
  return nodes.flatMap((n): string[] => {
    if (n.kind === "text") return [`${indent}text ${JSON.stringify(n.text)}`];
    if (n.kind === "var") return [`${indent}var ${exprText(n.e)}`];
    if (n.kind === "include") return [`${indent}include "${n.file}"`];
    if (n.kind === "for") return [`${indent}for ${n.name} in ${exprText(n.e)}`, ...tree(n.body, `${indent}  `)];
    const no = n.no.length ? [`${indent}else`, ...tree(n.no, `${indent}  `)] : [];
    return [`${indent}if ${exprText(n.e)}`, ...tree(n.yes, `${indent}  `), ...no];
  });
}

// A page, with one line end at its end.
const write = (text: string) => process.stdout.write(text.endsWith("\n") ? text : `${text}\n`);

function command(word: string, args: string[]): void {
  if (word === "help") console.log(HELP.join("\n"));
  else if (word === "render" && args.length > 0) {
    const data = readData(args[1]);
    const nodes = load(args[0]);
    write(mode === "walk" ? render(nodes, data) : compile(nodes)(data, helpers));
  }
  else if (word === "tokens" && args.length === 1) {
    for (const t of tokenize(args[0], read(args[0]))) console.log(`${t.where}: ${t.kind} ${JSON.stringify(t.text)}`);
  }
  else if (word === "tree" && args.length === 1) console.log(tree(load(args[0])).join("\n") || "an empty page");
  else if (word === "strict" && (args[0] === "on" || args[0] === "off")) {
    strict = args[0] === "on";
    console.log(`strict: ${args[0]}`);
  }
  else if (word === "code" && args.length === 1) console.log(gen(load(args[0]), 0).trimEnd() || "no code: an empty page");
  else if (word === "mode" && (args[0] === "walk" || args[0] === "compile")) console.log(`mode: ${(mode = args[0])}`);
  else if (word === "compare" && args.length > 0) {
    const data = readData(args[1]);
    const nodes = load(args[0]);
    console.log(render(nodes, data) === compile(nodes)(data, helpers) ? "they agree" : "they differ");
  }
  else if (word === "count" && args.length > 0) {
    const data = readData(args[1]);
    const nodes = load(args[0]);
    if (!nodes.length) return console.log("an empty page");
    visits = 0;
    for (let k = 0; k < 100; k++) render(nodes, data);
    const walked = visits;
    visits = 0;
    const run = compile(nodes);
    for (let k = 0; k < 100; k++) run(data, helpers);
    console.log(`walker: ${walked} node visits; compiled: ${visits}, all while compiling`);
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
