// my-client: an MCP client, written from nothing, with no library. It starts an MCP server as a child program
// and talks to it in JSON-RPC, one message a line. Start it with node client.ts, then type help.
import { type ChildProcess, spawn } from "node:child_process";
import { createInterface } from "node:readline";

// The commands the client knows, as help shows them.
const HELP = [
  "connect <command>        start an MCP server: connect node .gitranks/server.mjs",
  "help                     this list",
  "exit                     stop the client",
];
let server: ChildProcess | undefined;

function say(text: string): void {
  console.log(text);
}

function firstWord(text: string): [string, string] {
  const [, word = "", rest = ""] = /^(\S*)\s*([\s\S]*)$/.exec(text.trim()) ?? [];
  return [word, rest];
}

async function connect(command: string): Promise<void> {
  const words = [...command.matchAll(/"([^"]*)"|(\S+)/g)].map((m) => m[1] ?? m[2]);
  if (!words.length) return say("connect needs a command: connect node .gitranks/server.mjs");
  server?.kill();
  server = undefined;
  // node is the Node that runs this client, so the same command works on every system.
  const program = words[0] === "node" ? process.execPath : words[0];
  const child = spawn(program, words.slice(1), { stdio: ["pipe", "pipe", "ignore"] });
  try {
    await new Promise((started, failed) => child.once("spawn", started).once("error", failed));
  } catch (error: any) {
    return say(`could not start ${words[0]}: ${error.code === "ENOENT" ? "no such program" : error.message}`);
  }
  server = child;
  say(`started: ${command}`);
}

async function run(word: string, rest: string): Promise<void> {
  if (word === "help") HELP.forEach((line) => say(line));
  else if (word === "connect") await connect(rest);
  else say(`unknown command: ${word}. Type help for the list.`);
}

// Read your commands one at a time. The prompt shows only when you type at a terminal.
say("my-client: ready. Type help for the commands.");
const lines = createInterface({ input: process.stdin })[Symbol.asyncIterator]();
while (true) {
  if (process.stdin.isTTY) process.stdout.write("client> ");
  const line = await lines.next();
  if (line.done) break;
  const [word, rest] = firstWord(line.value.trim());
  if (word === "exit") break;
  if (word) await run(word, rest);
}
process.exit(0);
