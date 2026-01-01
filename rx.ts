// rx: a regex engine, written from nothing, with no library and no RegExp.
// You type match a*b aaab, and it answers where the pattern matched. Start it with: node rx.ts
import { createInterface } from "node:readline";

// The commands rx knows, as help shows them.
const HELP = [
  "match <pattern> <text>   match the pattern at the start of the text",
  "find <pattern> <text>    find the first match anywhere in the text",
  "steps <pattern> <text>   find, and count the steps it took",
  "groups <pattern> <text>  find, and show what each group matched",
  "tree <pattern>           show the tree the pattern is read into",
  "program <pattern>        show the program the machine runs",
  "ways <pattern>           show where the machine's ways wait at the start",
  "race <pattern> <text>    find with backtracking and with the machine",
  "help                     this list",
  "exit                     stop rx",
];

// The text, as a list of code points: é and 😀 are one character each.
let text: string[] = [];

// A pattern read into a tree: each node is one piece of the pattern.
type Node =
  | { t: "seq"; items: Node[] }
  | { t: "rep"; x: Node; min: number; max: number; lazy: boolean }
  | { t: "group"; x: Node; n: number }
  | { t: "alt"; options: Node[] }
  | { t: "class"; ranges: string[][]; not: boolean }
  | { t: "start" }
  | { t: "end" }
  | { t: "any" }
  | { t: "char"; c: string };
const MANY = Infinity;
class PatternError extends Error {}
const cp = (c: string) => c.codePointAt(0) ?? -1; // a character's number, its code point

// The parser reads the pattern one character at a time, from pat[at].
let pat: string[] = [];
let at = 0;
let groupCount = 0;
function parse(pattern: string): Node {
  [pat, at, groupCount] = [Array.from(pattern), 0, 0];
  const node = parseAlt();
  if (at < pat.length) throw new PatternError(`unmatched ) at ${at}`);
  return node;
}
// Lowest first: a|b, then ab, then a*, then one piece. So ab|cd is (ab)|(cd), and ab* is a(b*).
function parseAlt(): Node {
  const options = [parseSeq()];
  while (pat[at] === "|") {
    at++;
    options.push(parseSeq());
  }
  return options.length === 1 ? options[0] : { t: "alt", options };
}
function parseSeq(): Node {
  const items: Node[] = [];
  while (at < pat.length && pat[at] !== "|" && pat[at] !== ")") items.push(parseRep());
  return items.length === 1 ? items[0] : { t: "seq", items };
}
// x* lets x come any number of times, none too: from min to max times.
function parseRep(): Node {
  const x = parseAtom();
  const c = pat[at];
  let [min, max] = c === "*" ? [0, MANY] : c === "+" ? [1, MANY] : c === "?" ? [0, 1] : [-1, -1];
  if (c === "{") [min, max] = parseCount();
  else if (min >= 0) at++;
  if (min < 0) return x;
  const lazy = pat[at] === "?"; // x*? and the like: as few times as will do
  if (lazy) at++;
  return { t: "rep", x, min, max, lazy };
}
// {3} is 3 times, {2,} at least 2, {2,5} from 2 to 5, and no number over 100.
function parseCount(): [number, number] {
  const from = at++;
  const num = () => {
    let digits = "";
    while (pat[at] >= "0" && pat[at] <= "9") digits += pat[at++];
    return digits === "" ? -1 : Number(digits);
  };
  const min = num();
  let max = min;
  if (pat[at] === ",") [at, max] = [at + 1, MANY];
  if (max === MANY && pat[at] !== "}") max = num();
  if (pat[at++] !== "}" || min < 0 || min > 100 || max < min || (max > 100 && max !== MANY)) {
    throw new PatternError(`bad {m,n} at ${from}`);
  }
  return [min, max];
}
function parseAtom(): Node {
  const c = pat[at++];
  if ("*+?{".includes(c)) throw new PatternError(`nothing to repeat at ${at - 1}`);
  if (c === ".") return { t: "any" };
  if (c === "^") return { t: "start" };
  if (c === "$") return { t: "end" };
  if (c === "(") {
    const n = ++groupCount;
    const x = parseAlt();
    if (pat[at++] !== ")") throw new PatternError(`missing ) at ${at - 1}`);
    return { t: "group", x, n };
  }
  if (c === "[") return parseClass();
  if (c === "\\") return escape();
  return { t: "char", c };
}

// [abc], [a-z0-9], [^ab]: one character that is, or with ^ is not, in the class.
type Piece = Extract<Node, { t: "char" | "class" }>; // a character, or a shorthand such as \d
const item = (): Piece => (pat[at] === "\\" ? (at++, escape()) : { t: "char", c: pat[at++] });
function parseClass(): Node {
  const from = at - 1;
  const not = pat[at] === "^";
  if (not) at++;
  const ranges: string[][] = [];
  while (pat[at] !== "]") {
    if (at >= pat.length) throw new PatternError(`missing ] at ${from}`);
    const lo = item();
    if (lo.t === "class") {
      ranges.push(...lo.ranges); // \d in a class brings every range of \d
      continue;
    }
    const hi = pat[at] === "-" && at + 1 < pat.length && pat[at + 1] !== "]" ? (at++, item()) : lo;
    if (hi.t !== "char" || cp(hi.c) < cp(lo.c)) throw new PatternError(`bad range at ${at - 1}`);
    ranges.push([lo.c, hi.c]);
  }
  at++;
  return { t: "class", ranges, not };
}

// \d a digit, \w a letter, digit or _, \s a space or a tab. \ before any other sign is that sign: \. is a dot.
const ESCAPES: Record<string, string[][]> = {
  d: [["0", "9"]],
  w: [["a", "z"], ["A", "Z"], ["0", "9"], ["_", "_"]],
  s: [[" ", " "], ["\t", "\t"]],
};
function escape(): Piece {
  const c = pat[at++];
  if (c === undefined) throw new PatternError(`nothing after \\ at ${at - 2}`);
  if (Object.hasOwn(ESCAPES, c)) return { t: "class", ranges: ESCAPES[c], not: false };
  const word = (c >= "a" && c <= "z") || (c >= "A" && c <= "Z") || (c >= "0" && c <= "9");
  if (word) throw new PatternError(`bad escape \\${c} at ${at - 2}`);
  return { t: "char", c };
}

// The tree as one line, such as seq('a', rep(0, many, 'b')).
function show(node: Node): string {
  if (node.t === "seq") return `seq(${node.items.map(show).join(", ")})`;
  if (node.t === "rep") {
    const max = node.max === MANY ? "many" : node.max;
    return `${node.lazy ? "lazy" : "rep"}(${node.min}, ${max}, ${show(node.x)})`;
  }
  if (node.t === "group") return `group(${node.n}, ${show(node.x)})`;
  if (node.t === "alt") return `alt(${node.options.map(show).join(", ")})`;
  if (node.t === "class") {
    const ranges = node.ranges.map(([lo, hi]) => (lo === hi ? lo : `${lo}-${hi}`));
    return `[${node.not ? "^" : ""}${ranges.join("")}]`;
  }
  if (node.t === "char") return `'${node.c}'`;
  return node.t;
}

// The matcher tries a node at text[i], then calls k, the rest of the match, with where the node ended. When the
// rest fails, it comes back and tries another way, if the node has one: that is backtracking.
let steps = 0;
let spans: number[][] = []; // where each group matched, [-1, -1] when it did not
// (a+)+b tries every way to split the a's before it fails, so its steps double with each a. A limit keeps the
// prompt from hanging.
// Each node a match goes into is one call deeper, and a long text means many: past DEEPEST, rx gives up too, at the
// same depth in both languages, long before the call stack runs out.
const LIMIT = 100000;
const DEEPEST = 120;
let depth = 0;
class GaveUp extends Error {}
function m(node: Node, i: number, k: (j: number) => boolean): boolean {
  if (++steps > LIMIT) throw new GaveUp(`gave up after ${LIMIT} steps`);
  depth++;
  try {
    if (depth > DEEPEST) throw new GaveUp(`too deep: more than ${DEEPEST} calls inside each other`);
    return fit(node, i, k);
  } finally {
    depth--;
  }
}
// The node itself: does it fit at text[i], and does the rest, k, match after it?
function fit(node: Node, i: number, k: (j: number) => boolean): boolean {
  if (node.t === "char") return text[i] === node.c && k(i + 1);
  if (node.t === "any") return i < text.length && k(i + 1);
  if (node.t === "start") return i === 0 && k(i);
  if (node.t === "end") return i === text.length && k(i);
  if (node.t === "rep") return rep(node, 0, i, k);
  if (node.t === "group") {
    return m(node.x, i, (j) => {
      const old = spans[node.n];
      spans[node.n] = [i, j]; // the group matched from i to j, unless the rest fails
      if (k(j)) return true;
      spans[node.n] = old;
      return false;
    });
  }
  if (node.t === "alt") return node.options.some((x) => m(x, i, k));
  if (node.t === "class") {
    const c = cp(text[i] ?? "");
    const inside = node.ranges.some(([lo, hi]) => c >= cp(lo) && c <= cp(hi));
    return i < text.length && inside !== node.not && k(i + 1);
  }
  return seq(node.items, 0, i, k);
}
// A sequence: the first item, then the rest of the sequence, then k.
function seq(items: Node[], n: number, i: number, k: (j: number) => boolean): boolean {
  return n === items.length ? k(i) : m(items[n], i, (j) => seq(items, n + 1, j, k));
}
// The heart of the classic question: at x*, take one more x and stay on x*, or stop. Greedy: one more first, and
// stop only when that fails. A pass of x that matched nothing ends the repeat, or x* could go round for ever.
// Lazy: stop first, and one more x only when the rest fails.
function rep(node: Node & { t: "rep" }, count: number, i: number, k: (j: number) => boolean): boolean {
  const again = (j: number) => (j === i && count >= node.min ? k(j) : rep(node, count + 1, j, k));
  const more = () => count < node.max && m(node.x, i, again);
  const stop = () => count >= node.min && k(i);
  return node.lazy ? stop() || more() : more() || stop();
}

// Try the tree at each start in turn: the first start where it matches wins. match tries only the start of the text.
function search(tree: Node, anywhere: boolean): number[][] | null {
  steps = 0;
  for (let start = 0; start <= (anywhere ? text.length : 0); start++) {
    spans = Array.from({ length: groupCount + 1 }, () => [-1, -1]);
    let end = -1;
    if (m(tree, start, (j) => ((end = j), true))) {
      spans[0] = [start, end];
      return spans;
    }
  }
  return null;
}

// The machine: the tree compiled into a program, then run on every way at once, so it never backtracks. Each
// instruction is a leaf to fit, a split into two ways (x first), a jump, or the match.
type Ins =
  | { op: "split"; x: number; y: number }
  | { op: "jmp"; x: number }
  | { op: "leaf"; node: Node }
  | { op: "match" };
let prog: Ins[] = [];
function emit<T extends Ins>(ins: T): T {
  if (prog.length >= 5000) throw new PatternError("the program is too long for the machine");
  prog.push(ins);
  return ins;
}
function compile(node: Node): void {
  if (node.t === "seq") node.items.forEach(compile);
  else if (node.t === "group") compile(node.x); // the machine finds where a match is, not its groups
  else if (node.t === "alt") either(node.options);
  else if (node.t === "rep") {
    for (let n = 0; n < node.min; n++) compile(node.x);
    // x* loops back to one split; x{2,4} has a split before each of its optional copies.
    const loop = prog.length;
    const splits = [];
    for (let n = node.min; n < (node.max === MANY ? node.min + 1 : node.max); n++) {
      splits.push(emit({ op: "split", x: prog.length + 1, y: 0 }));
      compile(node.x);
    }
    if (node.max === MANY) emit({ op: "jmp", x: loop });
    for (const split of splits) [split.x, split.y] = node.lazy ? [prog.length, split.x] : [split.x, prog.length];
  }
  else emit({ op: "leaf", node });
}
// a|b|c: split to a or to the rest, and a jumps over the rest.
function either(options: Node[]): void {
  if (options.length === 1) return compile(options[0]);
  const split = emit({ op: "split", x: prog.length + 1, y: 0 });
  compile(options[0]);
  const jump = emit({ op: "jmp", x: 0 });
  split.y = prog.length;
  either(options.slice(1));
  jump.x = prog.length;
}
function program(tree: Node): Ins[] {
  prog = [];
  compile(tree);
  prog.push({ op: "match" });
  return prog;
}
function showIns(ins: Ins, n: number): string {
  if (ins.op === "leaf") return `${n} ${show(ins.node)}`;
  if (ins.op === "split") return `${n} split ${ins.x} ${ins.y}`;
  if (ins.op === "jmp") return `${n} jmp ${ins.x}`;
  return `${n} match`;
}

// A thread is one way through the program: the instruction it waits at, and where its match started. add follows
// jumps, splits and anchors at once, until each way waits at a leaf or at the match. A way that comes to an
// instruction another way reached first is dropped: from there it would only do the same again.
type Thread = { pc: number; start: number };
function add(list: Thread[], seen: Set<number>, first: Thread, i: number): void {
  const todo = [first];
  while (todo.length) {
    const th = todo.pop()!;
    if (seen.has(th.pc)) continue;
    seen.add(th.pc);
    steps++;
    const ins = prog[th.pc];
    const on = (...pcs: number[]) => todo.push(...pcs.map((pc) => ({ pc, start: th.start })));
    if (ins.op === "jmp") on(ins.x);
    else if (ins.op === "split") on(ins.y, ins.x); // x on top of the pile, so x goes first
    else if (ins.op === "leaf" && (ins.node.t === "start" || ins.node.t === "end")) {
      if (fit(ins.node, i, () => true)) on(th.pc + 1);
    } else list.push(th); // a leaf to fit at text[i], or the match
  }
}

// All threads move one character at a time, together, a thread that started earlier first. An instruction holds
// one thread at most, so the steps grow with the text times the program, and never faster.
function machine(): number[] | null {
  steps = 0;
  let threads: Thread[] = [];
  let seen = new Set<number>();
  let found: number[] | null = null;
  for (let i = 0; i <= text.length; i++) {
    if (!found) add(threads, seen, { pc: 0, start: i }, i); // a new way, for a match that starts here
    const next: Thread[] = [];
    const nextSeen = new Set<number>();
    for (const th of threads) {
      const ins = prog[th.pc];
      if (ins.op === "match") {
        found = [th.start, i]; // the ways after this one are less preferred, so they stop here
        break;
      }
      steps++; // a leaf tried at text[i]: fit, not m, so the backtracker's limits do not apply
      if (ins.op === "leaf" && fit(ins.node, i, () => true)) add(next, nextSeen, { pc: th.pc + 1, start: th.start }, i + 1);
    }
    [threads, seen] = [next, nextSeen];
  }
  return found;
}

const span = ([a, b]: number[]) => (a < 0 ? "none" : `"${text.slice(a, b).join("")}" at ${a} to ${b}`);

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
  try {
    const tree = parse(pattern);
    if (name === "tree") return show(tree);
    if (name === "program") return program(tree).map(showIns).join(", ");
    text = Array.from(said);
    if (name === "ways") {
      const ways: Thread[] = [];
      program(tree);
      add(ways, new Set(), { pc: 0, start: 0 }, 0);
      return ways.map((th) => showIns(prog[th.pc], th.pc)).join(", ");
    }
    if (name === "race") return race(tree);
    const found = search(tree, name !== "match");
    if (name === "steps") return `${found ? `matched ${span(found[0])}` : "no match"} after ${steps} steps`;
    if (!found) return "no match";
    if (name === "groups") return found.map((s, n) => `${n} ${span(s)}`).join(", ");
    return `matched ${span(found[0])}`;
  } catch (error) {
    if (error instanceof PatternError) return `error: ${error.message}`;
    if (error instanceof GaveUp) return error.message;
    // Groups inside groups, hundreds deep, can still use up the call stack while the pattern is read.
    if (error instanceof RangeError) return "too deep for the call stack";
    throw error;
  }
}

// Both engines find the pattern in the text, each counting its own steps.
function race(tree: Node): string {
  program(tree);
  const answers = [];
  for (const name of ["backtracking", "machine"]) {
    try {
      const found = name === "machine" ? machine() : (search(tree, true)?.[0] ?? null);
      answers.push(`${name} ${found ? `matched ${span(found)}` : "no match"} after ${steps} steps`);
    } catch (error) {
      if (!(error instanceof GaveUp)) throw error;
      answers.push(`${name} ${error.message}`);
    }
  }
  return answers.join("; ");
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
