// server: a model server that batches requests, written from nothing, with no library.
// Callers send requests, and a slow stand-in model writes each reply a token at a time. Start it with: node server.ts
import { createInterface } from "node:readline";

// The commands server knows, as help shows them.
const HELP = [
  "send <caller> <tokens>  a caller asks for a reply of so many tokens",
  "tick <ms>               move the clock on",
  "status                  the time, what the model is doing and what waits",
  "help                    this list",
  "exit                    stop server",
];

// The stand-in model's made-up speed. Each step of the model writes one more token for every request on it.
const STEP = 40; // ms each step takes, however many requests it writes for
const EACH = 10; // ms more for each request in the step

// A request, as the server keeps it.
type Request = {
  id: string; // r1, r2 and on, in the order they came
  caller: string; // who sent it, such as ana
  tokens: number; // how many tokens its reply has
  state: string; // waiting, running or done, and later refused, cancelled, timed out or failed
  at: number; // the time it came, in ms
};

// A number of tokens, as a person says it: 1 token, 2 tokens.
const tokensOf = (n: number) => `${n} ${n === 1 ? "token" : "tokens"}`;

// The server: the requests and the queue they wait in.
class Server {
  requests: Request[] = []; // every request, in the order it came
  queue: Request[] = []; // the requests that wait for the model, the oldest first
  now = 0; // the clock, in ms. It moves only when you tick, never by itself.
  batch: Request[] = []; // the requests on the model
  ends = -1; // the time the model's step ends, or -1 while the model is idle

  // A caller sends a request. It waits in the queue for the model.
  send(caller: string, tokens: number): string {
    const request: Request = { id: `r${this.requests.length + 1}`, caller, tokens, state: "waiting", at: this.now };
    this.requests.push(request);
    this.queue.push(request);
    return `${request.id} from ${caller}: ${tokensOf(tokens)}, ${this.queue.length} waiting`;
  }

  // The time, what the model is doing, and what waits.
  status(): string {
    const said = [`time ${this.now}ms`];
    const waiting = this.queue.map((r) => `${r.id} from ${r.caller} for ${tokensOf(r.tokens)}, ${this.now - r.at}ms so far`);
    said.push(waiting.length ? `waiting: ${waiting.join("; ")}` : "nothing waits");
    return said.join("\n");
  }

  // Move the clock on to the time `to`. Gives back what happened on the way, a line each.
  advance(to: number): string[] {
    const said: string[] = [];
    for (;;) {
      const at = this.ends >= 0 ? this.ends : this.queue.length ? this.now : Infinity;
      if (at > to) break;
      this.now = Math.max(this.now, at);
      if (this.ends >= 0) this.end(said);
      else this.begin(said);
    }
    this.now = to;
    return said;
  }

  // The model takes the oldest request and writes its whole reply: one step for each token.
  begin(said: string[]): void {
    this.batch = this.queue.splice(0, 1);
    this.batch[0].state = "running";
    this.ends = this.now + (STEP + EACH) * this.batch[0].tokens;
  }

  // The reply is written, and its caller gets it whole.
  end(said: string[]): void {
    this.ends = -1;
    for (const r of this.batch) {
      r.state = "done";
      said.push(`${this.now}ms: ${r.id} done: all ${tokensOf(r.tokens)} go to ${r.caller} at once, ${this.now - r.at}ms after it came`);
    }
    this.batch = [];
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
  const ms = /^[0-9]+$/.test(rest[0] ?? "") ? Number(rest[0]) : -1;
  if (name === "tick") return ms >= 1 && ms <= 60000 ? [...server.advance(server.now + ms), `time ${server.now}ms`].join("\n") : "usage: tick <ms>, from 1 to 60000";
  if (name === "status") return server.status();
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
