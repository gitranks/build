// limiter: a rate limiter, written from nothing, with no library.
// You type hit alice, and it answers allowed or denied. Start it with: node limiter.ts
import { createInterface } from "node:readline";

// The commands the limiter knows, as help shows them.
const HELP = [
  "wait <seconds>        move the clock on, such as wait 2.5",
  "time                  say what the clock reads",
  "help                  this list",
  "exit                  stop the limiter",
];

// The clock, in milliseconds. Only wait moves it, and the real clock is never read, so every run is the same.
let now = 0;

// Milliseconds as seconds: 2500 is 2.5s, and 3000 is 3s.
const secs = (ms: number): string => `${ms / 1000}s`;

// Seconds as typed, such as 2.5, in whole milliseconds; null when the text is not a number of that shape.
function parseSeconds(text: string | undefined): number | null {
  return /^[0-9]{1,6}(\.[0-9]{1,3})?$/.test(text ?? "") ? Math.round(Number(text) * 1000) : null;
}

// The prompt limiter> shows only when you type at a terminal, not when another program sends the commands.
function ask(): void {
  if (process.stdin.isTTY) process.stdout.write("limiter> ");
}

// Run one command, its name and then its words, and give back the answer: always one line.
function run(words: string[]): string {
  const [name, word] = words;
  if (name === "wait") {
    const ms = parseSeconds(word);
    if (ms === null) return "usage: wait <seconds>, such as wait 2.5";
    now += ms;
    return `the clock is at ${secs(now)}`;
  }
  if (name === "time") return `the clock is at ${secs(now)}`;
  if (name === "help") return HELP.join("\n");
  return `unknown command: ${name}. Type help for the list.`;
}

console.log("limiter: ready. Type help for the commands.");
ask();
const input = createInterface({ input: process.stdin });
input.on("line", (line) => {
  const words = line.trim().split(/\s+/).filter((word) => word);
  if (words[0] === "exit") process.exit(0);
  if (words.length) console.log(run(words));
  ask();
});
