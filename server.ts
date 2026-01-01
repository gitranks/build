// server: a model server that batches requests, written from nothing, with no library.
// Callers send requests, and a slow stand-in model writes each reply a token at a time. Start it with: node server.ts
import { createInterface } from "node:readline";

// The commands server knows, as help shows them.
const HELP = [
  "send <caller> <tokens>  a caller asks for a reply of so many tokens",
  "help                    this list",
  "exit                    stop server",
];

// A request, as the server keeps it.
type Request = {
  id: string; // r1, r2 and on, in the order they came
  caller: string; // who sent it, such as ana
  tokens: number; // how many tokens its reply has
  state: string; // waiting, running or done, and later refused, cancelled, timed out or failed
};

// The server: the requests and the queue they wait in.
class Server {
  requests: Request[] = []; // every request, in the order it came
  queue: Request[] = []; // the requests that wait for the model, the oldest first

  // A caller sends a request. It waits in the queue for the model.
  send(caller: string, tokens: number): string {
    const request: Request = { id: `r${this.requests.length + 1}`, caller, tokens, state: "waiting" };
    this.requests.push(request);
    this.queue.push(request);
    return `${request.id} from ${caller}: ${tokens} ${tokens === 1 ? "token" : "tokens"}, ${this.queue.length} waiting`;
  }
}

// The prompt server> shows only when you type at a terminal, not when another program sends the commands.
function ask(): void {
  if (process.stdin.isTTY) process.stdout.write("server> ");
}

// Run one command, its name and then its words, and give back the answer.
function run(words: string[]): string {
  const [name, ...rest] = words;
  const tokens = /^[0-9]+$/.test(rest[1] ?? "") ? Number(rest[1]) : 0;
  if (name === "send") return rest.length === 2 && tokens >= 1 && tokens <= 50 ? server.send(rest[0], tokens) : "usage: send <caller> <tokens>, tokens from 1 to 50";
  if (name === "help") return HELP.join("\n");
  return `unknown command: ${name}. Type help for the list.`;
}

const server = new Server();
console.log("server: ready. Type help for the commands.");
ask();
const input = createInterface({ input: process.stdin });
input.on("line", (line) => {
  const words = line.trim().split(/\s+/).filter((word) => word);
  if (words[0] === "exit") process.exit(0);
  if (words.length) console.log(run(words));
  ask();
});
