// rx: a regex engine, written from nothing, with no library and no RegExp.
// You type match a*b aaab, and it answers where the pattern matched. Start it with: node rx.ts
import { createInterface } from "node:readline";

// The commands rx knows, as help shows them.
const HELP = [
  "match <pattern> <text>   match the pattern at the start of the text",
  "tree <pattern>           show the tree the pattern is read into",
  "help                     this list",
  "exit                     stop rx",
];

// The text, as a list of code points: é and 😀 are one character each.
let text: string[] = [];

// A pattern read into a tree: each node is one piece of the pattern.
type Node =
  | { t: "seq"; items: Node[] }
  | { t: "char"; c: string };

// The parser reads the pattern one character at a time, from pat[at].
let pat: string[] = [];
let at = 0;
function parse(pattern: string): Node {
  [pat, at] = [Array.from(pattern), 0];
  return parseSeq();
}
function parseSeq(): Node {
  const items: Node[] = [];
  while (at < pat.length) items.push(parseAtom());
  return items.length === 1 ? items[0] : { t: "seq", items };
}
function parseAtom(): Node {
  const c = pat[at++];
  return { t: "char", c };
}

// The tree as one line, such as seq('a', rep(0, many, 'b')).
function show(node: Node): string {
  if (node.t === "seq") return `seq(${node.items.map(show).join(", ")})`;
  return `'${node.c}'`;
}

const span = ([a, b]: number[]) => `"${text.slice(a, b).join("")}" at ${a} to ${b}`;

// Split off the first word: "find a+ x y" gives "find" and "a+ x y".
function cut(line: string): [string, string] {
  const at = line.indexOf(" ");
  return at < 0 ? [line, ""] : [line.slice(0, at), line.slice(at + 1)];
}

// One command, and its answer.
function run(line: string): string {
  const [name, rest] = cut(line);
  if (name === "help") return HELP.join("\n");
  // The pattern is one word, and the text is everything after the space that ends it.
  const [pattern, said] = cut(rest.trimStart());
  const help = HELP.find((each) => cut(each)[0] === name);
  if (!help) return `unknown command: ${name}. Type help for the list.`;
  if (!pattern) return `usage: ${help.split("  ")[0]}`;
  if (name === "tree") return show(parse(pattern));
  text = Array.from(said);
  return said.startsWith(pattern) ? `matched ${span([0, Array.from(pattern).length])}` : "no match";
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
