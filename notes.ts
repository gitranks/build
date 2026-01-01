// notes: search over your own notes, and answers from them, written from nothing, with no library.
// Start it: node notes.ts. Then type add notes, and ask a question.
import { createInterface } from "node:readline";

// The commands you can type, as help shows them.
const HELP = [
  "help             this list",
  "exit             stop notes",
].join("\n");

// Do one command you typed.
async function run(command: string, arg: string) {
  if (command === "help") console.log(HELP);
  else console.log(`notes: unknown command ${command}. Type help for the commands.`);
}

// Read your lines one at a time. The prompt shows only at a terminal, not when a program sends the lines.
const lines = createInterface({ input: process.stdin })[Symbol.asyncIterator]();
async function line(): Promise<string | undefined> {
  if (process.stdin.isTTY) process.stdout.write("notes> ");
  return (await lines.next()).value;
}

console.log("notes: ready. Type help for the commands.");
for (let said = await line(); said !== undefined; said = await line()) {
  const text = said.trim();
  const at = text.indexOf(" ");
  const [command, arg] = at < 0 ? [text, ""] : [text.slice(0, at), text.slice(at + 1).trim()];
  if (command === "exit") break;
  if (text) await run(command, arg);
}
process.exit(0);
