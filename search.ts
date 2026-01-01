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

// The text of each file, by name.
let texts = new Map<string, string>();

// A word: letters and digits, in any alphabet.
const WORD = /[\p{L}\p{N}]+/gu;

// The words of a text, in NFC and lower case.
function tokens(text: string): string[] {
  return (text.normalize("NFC").match(WORD) ?? []).map((word) => word.toLowerCase());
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
    texts = new Map(names.map((file) => [file, fs.readFileSync(join(rest, file), "utf8")]));
    const bytes = names.reduce((sum, file) => sum + fs.statSync(join(rest, file)).size, 0);
    return `read ${rest}: ${count(names.length, "file")}, ${count(bytes, "byte")}`;
  }
  if (name === "search") {
    if (!rest) return "usage: search <word>";
    if (!texts.size) return "nothing is read yet: index a folder first";
    const [word] = tokens(rest);
    const found = [...texts.keys()].filter((file) => tokens(texts.get(file)!).includes(word));
    return found.length ? `${count(found.length, "file")}: ${found.join(", ")}` : `no file holds ${rest}`;
  }
  if (name === "words") {
    const words = tokens(rest);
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
