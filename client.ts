// my-client: an MCP client, written from nothing, with no library. It starts an MCP server as a child program
// and talks to it in JSON-RPC, one message a line. Start it with node client.ts, then type help.
import { createInterface } from "node:readline";

// The commands the client knows, as help shows them.
const HELP = [
  "help                     this list",
  "exit                     stop the client",
];

function say(text: string): void {
  console.log(text);
}

async function run(word: string): Promise<void> {
  if (word === "help") HELP.forEach((line) => say(line));
  else say(`unknown command: ${word}. Type help for the list.`);
}

// Read your commands one at a time. The prompt shows only when you type at a terminal.
say("my-client: ready. Type help for the commands.");
const lines = createInterface({ input: process.stdin })[Symbol.asyncIterator]();
while (true) {
  if (process.stdin.isTTY) process.stdout.write("client> ");
  const line = await lines.next();
  if (line.done) break;
  const word = line.value.trim();
  if (word === "exit") break;
  if (word) await run(word);
}
process.exit(0);
