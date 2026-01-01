// tok: a tokenizer that learns its pieces of text by byte pair encoding, written from nothing, with no library.
// You train it on a text, then encode turns any text into token ids. Start it with: node tok.ts
import { readFileSync, writeFileSync } from "node:fs";

// The commands tok knows, as help shows them.
const HELP = [
  "encode <text>          text to token ids, and each token's bytes",
  "decode <ids>           token ids back to text",
  "pairs <text>           the most frequent pairs side by side",
  "merge <text>           merge the top pair into a new token",
  "train <file> <merges>  learn up to this many merges from a file",
  "vocab                  the tokens tok knows",
  "roundtrip <text>       encode, decode, and compare",
  "save <file>            write the merges to a file",
  "load <file>            read the merges from a file",
  "count <text>           characters, bytes and tokens",
  "compare <text>         the tokens with fewer merges",
  "race <file> <merges>   train and encode both ways, and count the work",
  "heap <numbers>         push numbers on a heap, then pop them",
  "help                   this list",
  "exit                   stop tok",
];

// A special token: tok never splits it, and it gets the id after the last merge.
const END = "<|end|>";

// The tokens tok knows, by id: the bytes of each. Ids 0 to 255 are the 256 bytes.
let vocab: number[][] = Array.from({ length: 256 }, (_, id) => [id]);
let merges: number[][] = []; // the merges learned, in order: merge 0 made token 256, merge 1 made 257, and so on
// The work: pairs counted, and pairs looked at to find the top one or to encode.
let counted = 0;
let looked = 0;

// "1 token", "2 tokens": a count and its word.
const many = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
// Text to UTF-8 bytes: 1 for a, 2 for é, 4 for 😀. Every text has bytes, so none is unknown.
const toBytes = (text: string) => [...new TextEncoder().encode(text)];
// A token's bytes in brackets: printable ASCII as it is, any other byte as \x and two hex digits.
const show = (bytes: number[]) =>
  `[${bytes.map((b) => (b === 92 ? "\\\\" : b >= 32 && b < 127 ? String.fromCharCode(b) : `\\x${b.toString(16).padStart(2, "0")}`)).join("")}]`;
// The bytes of one token. The special token's id is the one after the last merge.
const piece = (id: number) => (id === vocab.length ? toBytes(END) : vocab[id]);
// Bytes back to text. Bytes that are not a whole character become �.
const toText = (bytes: number[]) => new TextDecoder().decode(Uint8Array.from(bytes));
// Text in quotes: a backslash doubled, and a control character, such as a line end, as \x and two hex digits.
const quote = (text: string) =>
  `"${[...text].map((c) => (c === "\\" ? "\\\\" : c < " " || c === "\x7f" ? `\\x${c.charCodeAt(0).toString(16).padStart(2, "0")}` : c)).join("")}"`;
// The ids of a line such as 104 105, or null when a word is not a whole number from 0 to 9999999.
function readIds(text: string): number[] | null {
  const words = text.split(" ").filter((word) => word);
  if (!words.length || !words.every((word) => word.length <= 7 && [...word].every((c) => c >= "0" && c <= "9"))) return null;
  return words.map(Number);
}

// A byte's kind: 1 a letter (or any byte beyond ASCII), 2 a digit, 3 a space or line end, 4 the rest.
const kind = (b: number) =>
  ((b | 32) >= 97 && (b | 32) <= 122) || b >= 128 ? 1 : b >= 48 && b <= 57 ? 2 : [9, 10, 13, 32].includes(b) ? 3 : 4;
// Split bytes into words: a run of one kind, with the space before it, so no token crosses a word.
function split(bytes: number[]): number[][] {
  const words: number[][] = [];
  for (let i = 0; i < bytes.length; ) {
    const start = i;
    const before = (j: number) => bytes[j] === 32 && j + 1 < bytes.length && kind(bytes[j + 1]) !== 3;
    if (before(i)) i++;
    const k = kind(bytes[i++]);
    while (i < bytes.length && kind(bytes[i]) === k && !(k === 3 && before(i))) i++;
    words.push(bytes.slice(start, i));
  }
  return words;
}

// The words of a text, each with how often it appears.
function wordsOf(text: string): [number[], number][] {
  const seen = new Map<string, [number[], number]>();
  // A special token splits the text, and is never part of a word.
  for (const word of text.split(END).flatMap((part) => split(toBytes(part)))) {
    const entry = seen.get(word.join(" "));
    if (entry) entry[1]++;
    else seen.set(word.join(" "), [word, 1]);
  }
  return [...seen.values()];
}

// How often each pair sits side by side, a word counted as often as it appears.
function countPairs(words: [number[], number][]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const [ids, n] of words) {
    for (let i = 0; i + 1 < ids.length; i++) {
      const key = `${ids[i]} ${ids[i + 1]}`;
      counts.set(key, (counts.get(key) ?? 0) + n);
      counted++;
    }
  }
  return counts;
}

// The pairs as [first id, second id, count], the most frequent first.
function ranked(counts: Map<string, number>): number[][] {
  looked += counts.size;
  // On a tie, the pair with the smaller first id comes first, then the smaller second id: never the order counted.
  return [...counts].map(([key, n]) => [...key.split(" ").map(Number), n]).sort((x, y) => y[2] - x[2] || x[0] - y[0] || x[1] - y[1]);
}

// The ids with each pair a, b side by side, from the left, made into the one id new.
function merge(ids: number[], [a, b]: number[], id: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < ids.length; i++) {
    if (ids[i] === a && ids[i + 1] === b) {
      out.push(id);
      i++;
    } else out.push(ids[i]);
  }
  return out;
}
// How many tokens the words make in all.
const tokens = (words: [number[], number][]) => words.reduce((sum, [ids, n]) => sum + ids.length * n, 0);

// Learn merges: count the pairs, make the top one a new token, and again, until count merges or no pair repeats.
function train(text: string, count: number, fast = true): string {
  merges = [];
  vocab = vocab.slice(0, 256);
  counted = looked = 0;
  const words = wordsOf(text);
  const before = tokens(words);
  // The fast way counts once and keeps the counts. where says which words hold each pair.
  const counts = new Map<string, number>();
  const where = new Map<string, Set<number>>();
  // Add the pairs of word w to the counts, or take them away when sign is -1.
  const tally = (w: number, sign: number) => {
    const [ids, n] = words[w];
    for (let i = 0; i + 1 < ids.length; i++) {
      const key = `${ids[i]} ${ids[i + 1]}`;
      const now = (counts.get(key) ?? 0) + sign * n;
      if (now) counts.set(key, now);
      else counts.delete(key);
      where.set(key, (where.get(key) ?? new Set()).add(w));
      counted++;
      changed.add(key);
    }
  };
  // Each count that changed goes on the heap. A stale entry is skipped when popped.
  const heap: number[][] = [];
  const changed = new Set<string>();
  const offer = () => {
    for (const key of changed) if (counts.has(key)) push(heap, [counts.get(key)!, ...key.split(" ").map(Number)]);
    changed.clear();
  };
  const top = () => {
    while (heap.length) {
      const [n, a, b] = pop(heap);
      looked++;
      if (counts.get(`${a} ${b}`) === n) return [a, b, n];
    }
    return [0, 0, 0];
  };
  if (fast) words.forEach((_, w) => tally(w, 1));
  offer();
  let seen = 0;
  while (merges.length < count) {
    const [a, b, n] = fast ? top() : (ranked(countPairs(words))[0] ?? [0, 0, 0]);
    if (n < 2) break;
    merges.push([a, b]);
    vocab.push([...vocab[a], ...vocab[b]]);
    // The fast way merges only the words that hold the pair, and changes only their counts.
    for (const w of fast ? [...(where.get(`${a} ${b}`) ?? [])].sort((x, y) => x - y) : words.keys()) {
      if (fast) tally(w, -1);
      words[w][0] = merge(words[w][0], [a, b], vocab.length - 1);
      if (fast) tally(w, 1);
    }
    offer();
    seen = n;
  }
  if (!merges.length) return "nothing learned: no pair comes twice";
  const [x, y] = merges[merges.length - 1];
  const last = `${vocab.length - 1} ${show(vocab[vocab.length - 1])} = ${show(vocab[x])} + ${show(vocab[y])}, seen ${seen} times`;
  const early = merges.length < count ? ", then no pair came twice" : "";
  const work = `counted ${counted} pairs, looked at ${looked}`;
  return `learned ${many(merges.length, "merge")}${early}, ${before} tokens became ${tokens(words)}. The last: ${last}. Work: ${work}`;
}

// A heap: a list kept so that its best entry is always first. Push and pop each move one entry along a single
// path, about log2 of the size long. Best is the largest count; on a tie, the smaller first id, then second.
const better = (x: number[], y: number[]) => x[0] > y[0] || (x[0] === y[0] && (x[1] < y[1] || (x[1] === y[1] && x[2] < y[2])));
function push(heap: number[][], entry: number[]) {
  for (let i = heap.push(entry) - 1; i > 0 && better(heap[i], heap[(i - 1) >> 1]); i = (i - 1) >> 1)
    [heap[i], heap[(i - 1) >> 1]] = [heap[(i - 1) >> 1], heap[i]];
}
function pop(heap: number[][]): number[] {
  const best = heap[0];
  const last = heap.pop()!;
  if (heap.length) heap[0] = last;
  for (let i = 0; ; ) {
    let next = i;
    for (const child of [2 * i + 1, 2 * i + 2]) if (child < heap.length && better(heap[child], heap[next])) next = child;
    if (next === i) return best;
    [heap[i], heap[next]] = [heap[next], heap[i]];
    i = next;
  }
}

// One word to ids: each merge in the order learned. upTo uses only the first merges.
function encodeWord(word: number[], upTo = merges.length): number[] {
  let ids = word;
  for (let m = 0; m < upTo; m++) {
    looked += ids.length;
    ids = merge(ids, merges[m], 256 + m);
  }
  return ids;
}

// The same ids with less work: a heap holds each pair that has a merge, the earliest learned first, then the
// left one. A merge offers the pairs beside it, and a stale entry is skipped. The work: each entry taken off.
function encodeByRank(word: number[]): number[] {
  const rank = new Map(merges.map(([a, b], m) => [`${a} ${b}`, m]));
  const ids: (number | null)[] = [...word];
  const [next, prev] = [ids.map((_, i) => i + 1), ids.map((_, i) => i - 1)];
  const heap: number[][] = [];
  const pairAt = (i: number) => (i >= 0 && next[i] < ids.length ? rank.get(`${ids[i]} ${ids[next[i]]}`) : undefined);
  const offer = (i: number) => pairAt(i) !== undefined && push(heap, [-pairAt(i)!, i, 0]);
  ids.forEach((_, i) => offer(i));
  while (heap.length) {
    const [r, i] = pop(heap);
    looked++;
    if (ids[i] === null || pairAt(i) !== -r) continue;
    const j = next[i];
    [ids[i], ids[j], next[i]] = [256 - r, null, next[j]];
    if (next[j] < ids.length) prev[next[j]] = i;
    offer(prev[i]);
    offer(i);
  }
  return ids.filter((id) => id !== null);
}

// Text to token ids.
// Each part between special tokens on its own, each word of a part on its own.
function encode(text: string, upTo = merges.length): number[] {
  const each = (word: number[]) => (upTo === merges.length ? encodeByRank(word) : encodeWord(word, upTo));
  return text.split(END).flatMap((part, i) => [...(i ? [vocab.length] : []), ...split(toBytes(part)).flatMap(each)]);
}
// Token ids to text: the bytes of each token joined, then read as text.
const decode = (ids: number[]) => toText(ids.flatMap(piece));

// Train both ways, then encode each different word, and count the work of each.
function race(text: string, count: number): string {
  train(text, count, false);
  if (!merges.length) return "nothing learned: no pair comes twice";
  const [learned, plain] = [merges.join(" "), `Train plain: counted ${counted} pairs, looked at ${looked}`];
  train(text, count);
  const same = learned === merges.join(" ") ? "the same merges" : "NOT the same merges";
  const fast = `fast: counted ${counted}, looked at ${looked}`;
  looked = 0;
  const ids = wordsOf(text).flatMap(([word]) => encodeWord(word));
  const encoded = `Encode each different word: looked at ${looked} pairs`;
  looked = 0;
  const byRank = wordsOf(text).flatMap(([word]) => encodeByRank(word));
  const sameIds = ids.join(" ") === byRank.join(" ") ? "the same ids" : "NOT the same ids";
  return `${many(merges.length, "merge")}, ${same}. ${plain}, ${fast}. ${encoded}, by rank ${looked}, ${sameIds}`;
}

// Answer one command with one line. The first word is the command, the rest its text.
function run(line: string): string {
  const name = line.split(" ")[0];
  const rest = line.slice(name.length + 1);
  if (name === "help") return HELP.join("\n");
  if (name === "encode") {
    if (!rest) return "usage: encode <text>";
    const ids = encode(rest);
    return `${many(ids.length, "token")}: ${ids.join(" ")} | ${ids.map((id) => show(piece(id))).join("")}`;
  }
  if (name === "decode") {
    const ids = readIds(rest);
    if (!ids || ids.some((id) => id > vocab.length)) return `usage: decode <ids>, each a number from 0 to ${vocab.length}`;
    return quote(decode(ids));
  }
  if (name === "pairs") {
    const top = ranked(countPairs(wordsOf(rest)));
    if (!top.length) return "usage: pairs <text>, a text of 2 bytes at least";
    return top.slice(0, 5).map(([a, b, n]) => `${show([a])}${show([b])} ${n}`).join(", ");
  }
  if (name === "merge") {
    const [a, b, n] = ranked(countPairs(wordsOf(rest)))[0] ?? [0, 0, 0];
    if (n < 2) return "usage: merge <text>, a text where a pair comes twice";
    const ids = merge(toBytes(rest), [a, b], 256);
    return `${show([a])} + ${show([b])} = 256, seen ${n} times: ${ids.join(" ")} | ${ids.map((id) => show(id === 256 ? [a, b] : [id])).join("")}`;
  }
  const words = rest.split(" ").filter((word) => word);
  const count = readIds(words[1] ?? "")?.[0] ?? 0;
  if (name === "train" || name === "race") {
    if (words.length !== 2 || count < 1 || count > 1000) return `usage: ${name} <file> <merges>, merges from 1 to 1000`;
    let text = "";
    try {
      text = readFileSync(words[0], "utf8");
    } catch {
      return `can not read the file ${words[0]}`;
    }
    return name === "race" ? race(text, count) : train(text, count);
  }
  if (name === "vocab") {
    const first = merges.slice(0, 10).map((_, m) => `${256 + m} ${show(vocab[256 + m])}`).join(", ");
    const learned = merges.length ? `${many(merges.length, "merge")}. The first: ${first}` : "no merges yet: train to learn some";
    return `${many(vocab.length + 1, "token")}: 256 bytes, the special ${END} as ${vocab.length}, and ${learned}`;
  }
  if (name === "roundtrip") {
    if (!rest) return "usage: roundtrip <text>";
    const ids = encode(rest);
    const back = decode(ids);
    // A token is part of a character when its bytes, made text and back, are not the same bytes.
    const parts = ids.filter((id) => toBytes(toText(piece(id))).join() !== piece(id).join()).length;
    const cut = parts ? `, ${parts} of them only part of a character` : "";
    return `${back === rest ? "the same text" : "NOT the same text"}: ${quote(back)}, from ${many(ids.length, "token")}${cut}`;
  }
  if (name === "save" || name === "load") {
    if (words.length !== 1) return `usage: ${name} <file>`;
    if (name === "save") {
      if (!merges.length) return "nothing to save: train first";
      try {
        writeFileSync(words[0], ["tok 1", ...merges.map(([a, b]) => `${a} ${b}`)].join("\n") + "\n");
      } catch {
        return `can not write the file ${words[0]}`;
      }
      return `saved ${many(merges.length, "merge")} to ${words[0]}`;
    }
    let lines: string[] = [];
    try {
      lines = readFileSync(words[0], "utf8").split("\n").filter((line) => line);
    } catch {
      return `can not read the file ${words[0]}`;
    }
    const pairs = lines.slice(1).map((line) => readIds(line) ?? []);
    // Each line is a pair of ids tok knows by then: a byte, or a token an earlier line made.
    if (lines[0] !== "tok 1" || !pairs.length || pairs.some((ids, m) => ids.length !== 2 || ids.some((id) => id >= 256 + m)))
      return `${words[0]} is not a file of merges that tok saved`;
    merges = pairs;
    vocab = vocab.slice(0, 256);
    for (const [a, b] of merges) vocab.push([...vocab[a], ...vocab[b]]);
    return `loaded ${many(merges.length, "merge")} from ${words[0]}`;
  }
  if (name === "count") {
    if (!rest) return "usage: count <text>";
    const counts = `${many([...rest].length, "character")}, ${many(toBytes(rest).length, "byte")}, ${many(encode(rest).length, "token")}`;
    // The tokens of each word, its space before it left out.
    const words = rest.split(END).flatMap((part) => split(toBytes(part))).filter((word) => kind(word[word.length - 1]) !== 3);
    const each = words.map((word) => `${toText(word[0] === 32 ? word.slice(1) : word)} ${encodeWord(word).length}`);
    return each.length ? `${counts}. Each word: ${each.join(", ")}` : counts;
  }
  if (name === "compare") {
    if (!rest) return "usage: compare <text>";
    // Every first part of the list of merges is a smaller tokenizer of its own.
    const sizes = [...new Set([0, 10, 50, 100, 200, 500, merges.length].filter((m) => m <= merges.length))];
    return sizes.map((m) => `${256 + m} ids: ${many(encode(rest, m).length, "token")}`).join(", ");
  }
  if (name === "heap") {
    const numbers = readIds(rest);
    if (!numbers || numbers.some((n) => n > 999999)) return "usage: heap <numbers>, each from 0 to 999999";
    const heap: number[][] = [];
    for (const n of numbers) push(heap, [n, 0, 0]);
    return numbers.map(() => pop(heap)[0]).join(" ");
  }
  return `unknown command: ${name}. Type help for the list.`;
}

console.log("tok: ready. Type help for the commands.");
// The prompt tok> shows only when you type at a terminal, not when another program sends the commands.
const ask = () => process.stdin.isTTY && process.stdout.write("tok> ");
// A line ends at \n, and spaces, tabs and line ends at its two ends are cut, as in Python.
function answer(line: string) {
  const words = line.replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, "");
  if (words.split(" ")[0] === "exit") process.exit(0);
  if (words) console.log(run(words));
  ask();
}
ask();
let pending = "";
process.stdin.setEncoding("utf8").on("data", (chunk) => {
  const lines = (pending + chunk).split("\n");
  pending = lines.pop() ?? "";
  for (const line of lines) answer(line);
}).on("end", () => pending && answer(pending));
