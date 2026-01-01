// search: a search engine over a folder of text files, with no library.
// Type index docs, then search fox. Start it with: node search.ts
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";

// The commands, as help lists them.
const HELP = [
  "index <folder>        read the .txt files of a folder",
  "search <words>        the files with every word",
  "search <a> OR <b>     the files with either",
  'search "<words>"      the words side by side',
  "search <start>*       any word that starts so",
  "search <word>~        the word or one close to it",
  "words <text>          the words kept from a text",
  "rank <tf|tfidf|bm25>  how results are ordered",
  "stats                 how big the index is",
  "vocab <start>         the words that start so",
  "complete <start>      the same, the most used first",
  "distance <a> <b>      the edits from a to b",
  "help                  this list",
  "exit                  stop search",
];

// Words too common to say anything about a file: left out of the index and of every query.
const STOP = new Set(["a", "an", "and", "are", "as", "at", "be", "by", "for", "from", "in", "is", "it", "of", "on", "or", "the", "to", "was"]);

// "no files", "1 file", "2 files": a count and its word.
const count = (n: number, what: string) => `${n || "no"} ${what}${n === 1 ? "" : "s"}`;

// The .txt files of a folder, sorted: a folder gives its names in no fixed order.
function filesOf(folder: string): string[] {
  if (!fs.existsSync(folder) || !fs.statSync(folder).isDirectory()) return [];
  return fs.readdirSync(folder).filter((name) => name.endsWith(".txt") && fs.statSync(join(folder, name)).isFile()).sort();
}

// A word: letters and digits, in any alphabet.
const WORD = /[\p{L}\p{N}]+/gu;

// A text's words in NFC and lower case, each with its place.
function tokens(text: string): [string, number][] {
  const words = (text.normalize("NFC").match(WORD) ?? []).map((word) => word.toLowerCase());
  return words.flatMap((word, place): [string, number][] => (STOP.has(word) ? [] : [[stem(word), place]]));
}

// Cut common endings, so cats is cat and running is run.
function stem(word: string): string {
  if (word.length <= 3) return word;
  if (word.endsWith("ies")) return `${word.slice(0, -3)}y`;
  if (/(ss|x|ch|sh)es$/.test(word)) return word.slice(0, -2);
  if (word.endsWith("s") && !/(ss|us|is)$/.test(word)) return word.slice(0, -1);
  if (word.endsWith("ing") && word.length > 5) return single(word.slice(0, -3));
  if (word.endsWith("ed") && word.length > 4) return single(word.slice(0, -2));
  return word;
}

// runn becomes run.
const single = (word: string) => (/([^aeiouls])\1$/.test(word) ? word.slice(0, -1) : word);

// The index: for each word, its postings (each file that holds it, with the places).
// For each file, its length in words.
let index = { folder: "", files: new Map<string, { hash: string; length: number }>(), words: new Map<string, Map<string, number[]>>() };

// The index is kept in index.json, so a restart keeps it.
const FILE = "index.json";

// Write a new file, then rename it over the old one: a crash leaves one whole file.
function save(): void {
  const words = [...index.words].map(([word, files]) => [word, Object.fromEntries(files)]);
  const saved = { folder: index.folder, files: Object.fromEntries(index.files), words: Object.fromEntries(words) };
  fs.writeFileSync(`${FILE}.new`, JSON.stringify(saved));
  fs.renameSync(`${FILE}.new`, FILE);
  sorted = null;
}

// Read index.json back, if it is there.
function load(): void {
  if (!fs.existsSync(FILE)) return;
  const saved = JSON.parse(fs.readFileSync(FILE, "utf8"));
  const words = Object.entries(saved.words as Record<string, Record<string, number[]>>);
  const postings = words.map(([word, files]) => [word, new Map(Object.entries(files))] as const);
  index = { folder: saved.folder, files: new Map(Object.entries(saved.files)), words: new Map(postings) };
}

// Put each word of a file in the index, with its places.
function add(file: string, text: string, hash: string): void {
  const words = tokens(text);
  for (const [word, place] of words) {
    if (!index.words.has(word)) index.words.set(word, new Map());
    const files = index.words.get(word)!;
    if (!files.has(file)) files.set(file, []);
    files.get(file)!.push(place);
  }
  index.files.set(file, { hash, length: words.length });
}

// Take a file out of every word's postings. A word no file holds goes too.
function forget(file: string): void {
  for (const [word, files] of index.words) if (files.delete(file) && !files.size) index.words.delete(word);
  index.files.delete(file);
}

// Bring the index up to date: only a new or changed file is read in again.
function update(folder: string, names: string[]): string {
  index.folder = folder;
  const counts = { new: 0, changed: 0, unchanged: 0, removed: 0 };
  // A file of the index not in the folder was deleted, or is of another folder.
  for (const file of [...index.files.keys()]) {
    if (names.includes(file)) continue;
    forget(file);
    counts.removed++;
  }
  for (const file of names) {
    const text = fs.readFileSync(join(folder, file), "utf8");
    const hash = createHash("sha256").update(text).digest("hex").slice(0, 16);
    const was = index.files.get(file);
    const what = !was ? "new" : was.hash === hash ? "unchanged" : "changed";
    counts[what]++;
    if (what === "unchanged") continue;
    if (was) forget(file);
    add(file, text, hash);
  }
  save();
  return `indexed ${folder}: ${Object.entries(counts).filter(([, n]) => n).map(([what, n]) => `${n} ${what}`).join(", ")}`;
}

// Every word of the index, sorted, so words that start alike stand together.
let sorted: string[] | null = null;

// A binary search finds the first word with the prefix; the others follow it.
function startingWith(prefix: string): string[] {
  sorted ??= [...index.words.keys()].sort();
  let low = 0;
  let high = sorted.length;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (sorted[middle] < prefix) low = middle + 1;
    else high = middle;
  }
  const found: string[] = [];
  while (sorted[low]?.startsWith(prefix)) found.push(sorted[low++]);
  return found;
}

// The words a query word stands for: ca* for each word that starts with ca.
// Each is found once a search and kept till the next.
const expanded = new Map<string, string[]>();
function expand(word: string): string[] {
  const start = word.slice(0, -1);
  if (word.endsWith("*") && !expanded.has(word)) expanded.set(word, startingWith(start));
  // A short word may be 1 edit off, a longer one 2.
  const max = [...start].length > 4 ? 2 : 1;
  if (word.endsWith("~") && !expanded.has(word)) expanded.set(word, near(start, max).map(([each]) => each).sort());
  return expanded.get(word) ?? [word];
}

// A query word's postings: for ca*, café's, cat's and catalog's merged.
function postings(word: string): Map<string, number[]> {
  const merged = new Map<string, number[]>();
  for (const each of expand(word)) {
    for (const [file, places] of index.words.get(each) ?? []) merged.set(file, [...(merged.get(file) ?? []), ...places]);
  }
  return merged;
}

// The edit distance: the fewest letters to add, take away or change to turn a into b.
// row[j]: the distance from the first i letters of a to the first j of b.
function distance(a: string, b: string): number {
  const [x, y] = [[...a], [...b]];
  let row = Array.from({ length: y.length + 1 }, (_, j) => j);
  for (let i = 1; i <= x.length; i++) {
    const next = [i];
    for (let j = 1; j <= y.length; j++) {
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1));
    }
    row = next;
  }
  return row[y.length];
}

// The words of the index at most max edits away, each with its distance.
let compared = 0; // words measured by the last search
function near(word: string, max: number): [string, number][] {
  const found: [string, number][] = [];
  for (const each of index.words.keys()) {
    // An edit changes the length by 1 at most, so skip a word too long or too short.
    if (Math.abs([...each].length - [...word].length) > max) continue;
    compared++;
    const d = distance(word, each);
    if (d <= max) found.push([each, d]);
  }
  return found;
}

// The closest word, 2 edits at most. On a tie: more files, then the order.
function nearest(word: string): string {
  const found = near(word, 2).map(([each, d]) => [each, d, index.words.get(each)!.size] as const);
  found.sort((a, b) => a[1] - b[1] || b[2] - a[2] || (a[0] < b[0] ? -1 : 1));
  return found[0]?.[0] ?? "";
}

// For each query word the index lacks, the closest word it has.
function suggest(words: string[]): string {
  const fixes = words.filter((word) => !/[*~]$/.test(word) && !index.words.has(word)).map(nearest);
  return fixes.some((word) => word) ? `. Did you mean ${fixes.filter((word) => word).join(" ")}?` : "";
}

// How well a file matches a query.
// tf counts the words. tf-idf weighs each by its rarity: a word in every file counts nothing.
// bm25: each repeat adds less, and a long file needs more of a word.
let rank = "bm25";
const [K1, B] = [1.2, 0.75];
function score(file: string, words: string[]): number {
  let total = 0;
  for (const word of words) {
    const files = postings(word);
    const tf = files?.get(file)?.length ?? 0;
    if (!files || !tf) continue;
    if (rank === "tf") total += tf;
    if (rank === "tfidf") total += tf * Math.log(index.files.size / files.size);
    if (rank === "bm25") total += bm25(tf, files.size, index.files.get(file)!.length);
  }
  return total;
}

// One word's bm25 part: tf times in a file of this length, in df files.
function bm25(tf: number, df: number, length: number): number {
  const n = index.files.size;
  const average = [...index.files.values()].reduce((sum, each) => sum + each.length, 0) / n;
  const idf = Math.log(1 + (n - df + 0.5) / (df + 0.5));
  return (idf * (tf * (K1 + 1))) / (tf + K1 * (1 - B + B * (length / average)));
}

// The terms of a group of the query: a file must hold every one.
// A term: a word, or a "phrase", each word with its place in it.
function termsOf(group: string): [string, number][][] {
  const terms = group.match(/"[^"]*"|[^\s"]+/g) ?? [];
  // ca* is kept as typed, in lower case. foks~ is cut first, to fok~.
  const wild = (term: string): [string, number][] => [[term.normalize("NFC").toLowerCase(), 0]];
  const typo = (term: string): [string, number][] => tokens(term).slice(0, 1).map(([word]) => [`${word}~`, 0]);
  const termOf = (term: string) => (term.endsWith("*") ? wild(term) : term.endsWith("~") ? typo(term) : tokens(term));
  return terms.map(termOf).filter((term) => term.length);
}

// The files where a term's words stand one after the other. A word is a phrase of one.
function holders(phrase: [string, number][]): Set<string> {
  const [first, start] = phrase[0];
  const found = new Set<string>();
  for (const [file, places] of postings(first)) {
    const there = (at: number) => phrase.every(([word, place]) => postings(word).get(file)?.includes(at + place - start));
    if (places.some(there)) found.add(file);
  }
  return found;
}

// A few words around the first match, each query word in [brackets].
function snippet(file: string, words: string[]): string {
  const path = join(index.folder, file);
  const text = fs.existsSync(path) ? fs.readFileSync(path, "utf8").normalize("NFC") : "";
  const spans = [...text.matchAll(WORD)];
  const hits = new Set(tokens(text).filter(([word]) => words.includes(word)).map(([, place]) => place));
  if (!hits.size) return "(the file changed since it was indexed)";
  const first = Math.min(...hits);
  const [from, to] = [Math.max(0, first - 4), Math.min(spans.length, first + 6)];
  let line = from > 0 ? "..." : "";
  for (let i = from; i < to; i++) {
    const between = i > from ? text.slice(spans[i - 1].index + spans[i - 1][0].length, spans[i].index) : "";
    line += between.replace(/\s+/g, " ") + (hits.has(i) ? `[${spans[i][0]}]` : spans[i][0]);
  }
  return line + (to < spans.length ? "..." : "");
}

// The prompt only at a terminal.
function ask(): void {
  if (process.stdin.isTTY) process.stdout.write("search> ");
}

// Run one command and give back the answer.
function run(name: string, rest: string): string {
  if (name === "index") {
    if (!rest) return "usage: index <folder>";
    const names = filesOf(rest);
    if (!names.length) return `no .txt files found in ${rest}`;
    return update(rest, names);
  }
  if (name === "search") {
    if (!index.files.size) return "the index is empty: index a folder first";
    const groups = rest.split(/\s+OR\s+/).map(termsOf).filter((terms) => terms.length);
    if (!groups.length) return "usage: search <words>. Stop words such as the are left out.";
    expanded.clear();
    compared = 0;
    const words = [...new Set(groups.flat(2).map(([word]) => word))];
    const found = new Set<string>();
    for (const terms of groups) {
      const each = terms.map(holders);
      for (const file of each[0]) if (each.every((files) => files.has(file))) found.add(file);
    }
    const measured = () => (compared ? `\nmeasured the distance to ${count(compared, "word")} of ${index.words.size}` : "");
    if (!found.size) return `no file holds ${rest}${suggest(words)}${measured()}`;
    const ranked = [...found].map((file) => ({ file, score: score(file, words) }));
    ranked.sort((a, b) => b.score - a.score || (a.file < b.file ? -1 : 1));
    const marked = words.flatMap(expand);
    const lines = ranked.slice(0, 5).map(({ file, score }, i) => `${i + 1}. ${file} ${score.toFixed(3)}: ${snippet(file, marked)}`);
    for (const word of words.filter((each) => /[*~]$/.test(each))) lines.unshift(`${word} stands for ${expand(word).join(", ")}`);
    if (compared) lines.unshift(measured().trim());
    if (ranked.length > 5) lines.push(`and ${count(ranked.length - 5, "more file")}`);
    return [`${count(found.size, "file")}, ranked by ${rank}:`, ...lines].join("\n");
  }
  if (name === "words") {
    // Each word with its place: a stop word leaves a gap.
    const words = tokens(rest).map(([word, place]) => `${word}@${place}`);
    return words.length ? `${count(words.length, "word")}: ${words.join(" ")}` : "no words to keep in that text";
  }
  if (name === "rank") {
    if (!["tf", "tfidf", "bm25"].includes(rest)) return "usage: rank <tf|tfidf|bm25>";
    rank = rest;
    return `results are ranked by ${rank} now`;
  }
  if (name === "stats") {
    if (!index.files.size) return "the index is empty: index a folder first";
    if (!index.words.size) return `the index holds ${count(index.files.size, "file")} and no words`;
    const postings = [...index.words.values()].reduce((sum, files) => sum + files.size, 0);
    const places = [...index.words.values()].reduce((sum, files) => sum + [...files.values()].flat().length, 0);
    const bytes = fs.existsSync(FILE) ? fs.statSync(FILE).size : 0;
    return `files ${index.files.size}, words ${index.words.size}, postings ${postings}, places ${places}, index.json ${bytes} bytes`;
  }
  if (name === "vocab") {
    const found = startingWith(rest.normalize("NFC").toLowerCase());
    if (!found.length) return `no word of the index starts with ${rest}`;
    return `${count(found.length, "word")}: ${found.slice(0, 20).join(", ")}${found.length > 20 ? ", ..." : ""}`;
  }
  if (name === "complete") {
    // The words that start so, those in more files first.
    const found = startingWith(rest.normalize("NFC").toLowerCase()).map((word) => [word, index.words.get(word)!.size] as const);
    if (!found.length) return `no word of the index starts with ${rest}`;
    found.sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
    return found.slice(0, 5).map(([word, files]) => `${word} (${count(files, "file")})`).join(", ");
  }
  if (name === "distance") {
    const [a, b, ...more] = rest.split(" ");
    if (!a || !b || more.length) return "usage: distance <a> <b>";
    return `from ${a} to ${b}: ${count(distance(a, b), "edit")}`;
  }
  if (name === "help") return HELP.join("\n");
  return `unknown command: ${name}. Type help for the list.`;
}

load();
const holds = index.files.size ? `${count(index.files.size, "file")} of ${index.folder}` : "nothing";
console.log(`search: ready, the index holds ${holds}. Type help for the commands.`);
ask();
createInterface({ input: process.stdin }).on("line", (line) => {
  const [name = "", ...words] = line.trim().split(/\s+/);
  if (name === "exit") process.exit(0);
  if (name) console.log(run(name, words.join(" ")));
  ask();
});
