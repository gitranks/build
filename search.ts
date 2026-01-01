// search: a search engine over a folder of text files, with no library.
// Type index docs, then search fox. Start it with: node search.ts
import * as fs from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";

// The commands, as help lists them.
const HELP = [
  "index <folder>        read the .txt files of a folder",
  "search <word>         the files with the word",
  "words <text>          the words kept from a text",
  "help                  this list",
  "exit                  stop search",
];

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
  return words.map((word, place): [string, number] => [word, place]);
}

// The index: for each word, its postings (each file that holds it, with the places).
// For each file, its length in words.
let index = { folder: "", files: new Map<string, { length: number }>(), words: new Map<string, Map<string, number[]>>() };

// Put each word of a file in the index, with its places.
function add(file: string, text: string): void {
  const words = tokens(text);
  for (const [word, place] of words) {
    if (!index.words.has(word)) index.words.set(word, new Map());
    const files = index.words.get(word)!;
    if (!files.has(file)) files.set(file, []);
    files.get(file)!.push(place);
  }
  index.files.set(file, { length: words.length });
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
    index = { folder: rest, files: new Map(), words: new Map() };
    for (const file of names) add(file, fs.readFileSync(join(rest, file), "utf8"));
    const words = [...index.files.values()].reduce((sum, file) => sum + file.length, 0);
    return `indexed ${rest}: ${count(names.length, "file")}, ${count(words, "word")}`;
  }
  if (name === "search") {
    if (!rest) return "usage: search <word>";
    if (!index.files.size) return "the index is empty: index a folder first";
    // No file is read: the index gives the files.
    const word = tokens(rest)[0]?.[0] ?? "";
    const found = [...(index.words.get(word)?.keys() ?? [])].sort();
    return found.length ? `${count(found.length, "file")}: ${found.join(", ")}` : `no file holds ${rest}`;
  }
  if (name === "words") {
    const words = tokens(rest).map(([word]) => word);
    return words.length ? `${count(words.length, "word")}: ${words.join(" ")}` : "no words in that text";
  }
  if (name === "help") return HELP.join("\n");
  return `unknown command: ${name}. Type help for the list.`;
}

console.log("search: ready. Type help for the commands.");
ask();
createInterface({ input: process.stdin }).on("line", (line) => {
  const [name = "", ...words] = line.trim().split(/\s+/);
  if (name === "exit") process.exit(0);
  if (name) console.log(run(name, words.join(" ")));
  ask();
});
