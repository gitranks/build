// server: a model server that batches requests, written from nothing, with no library.
// Callers send requests, and a slow stand-in model writes each reply a token at a time. Start it with: node server.ts
import { createInterface } from "node:readline";

// The commands server knows, as help shows them.
const HELP = [
  "send <caller> <tokens>  a caller asks for a reply of so many tokens",
  "tick <ms>               move the clock on",
  "status                  the time, what the model is doing and what waits",
  "report                  tokens a second, how busy the model was, how long callers wait",
  "cancel <request>        the caller of a request goes away, such as cancel r2",
  "fail                    the model step that ends next fails",
  "compare [ms]            one load with batches of 1, 2, 4 and 8, a request every so many ms",
  "help                    this list",
  "exit                    stop server",
];

// The stand-in model's made-up speed. Each step of the model writes one more token for every request on it.
const STEP = 40; // ms each step takes, however many requests it writes for
const EACH = 10; // ms more for each request in the step
const SIZE = 4; // the most requests the model takes at once
const WAIT = 100; // ms the oldest request waits for a full batch before a smaller one starts
const QUEUE = 40; // the most tokens the queue holds: a request that would go past it is refused
const GIVE_UP = 300; // ms a caller waits for the model, then it gives up. The server sees it when a step starts.

// A request, as the server keeps it.
type Request = {
  id: string; // r1, r2 and on, in the order they came
  caller: string; // who sent it, such as ana
  tokens: number; // how many tokens its reply has
  state: string; // waiting, running or done, and later refused, cancelled, timed out or failed
  at: number; // the time it came, in ms
  sent: number; // how many of its tokens went back to the caller so far
  first?: number; // the time its first token went back
  done?: number; // the time its last token went back
};

// A number of tokens, as a person says it: 1 token, 2 tokens.
const tokensOf = (n: number) => `${n} ${n === 1 ? "token" : "tokens"}`;

// a / b rounded to a whole number, a half up. Only whole numbers go in, so every language rounds the same way.
const round = (a: number, b: number) => Math.floor((2 * a + b) / (2 * b));

// The sum of some numbers.
const sum = (list: number[]) => list.reduce((total, each) => total + each, 0);

// The average and the worst of some waits, in ms.
const spread = (waits: number[]) => `${round(sum(waits), waits.length)}ms on average, ${Math.max(...waits)}ms at worst`;

// The tokens a second one caller gets after its first token, over replies that are done. 0 when none had a second.
function afterFirst(done: Request[]): number {
  const ms = sum(done.map((r) => (r.done as number) - (r.first as number)));
  return ms ? round(sum(done.map((r) => r.tokens - 1)) * 1000, ms) : 0;
}

// The server: the requests and the queue they wait in.
class Server {
  requests: Request[] = []; // every request, in the order it came
  queue: Request[] = []; // the requests that wait for the model, the oldest first
  now = 0; // the clock, in ms. It moves only when you tick, never by itself.
  batch: Request[] = []; // the requests on the model
  ends = -1; // the time the model's step ends, or -1 while the model is idle
  places = 0; // how many requests the step in progress was started for
  busy = 0; // the ms the model worked, step by step
  paid = 0; // the places of every step: one for each request a step was started for
  used = 0; // the places that wrote a token
  fails = false; // whether the step that ends next fails
  size: number; // the most requests the model takes at once

  constructor(size: number) {
    this.size = size;
  }

  // A caller sends a request. It waits in the queue for the model.
  send(caller: string, tokens: number): string {
    const request: Request = { id: `r${this.requests.length + 1}`, caller, tokens, state: "waiting", at: this.now, sent: 0 };
    this.requests.push(request);
    const waiting = this.queue.reduce((sum, each) => sum + each.tokens, 0);
    if (waiting + tokens > QUEUE) {
      request.state = "refused";
      return `${request.id} from ${caller} refused: ${tokensOf(waiting)} wait already, ${QUEUE} at most. Try again later.`;
    }
    this.queue.push(request);
    return `${request.id} from ${caller}: ${tokensOf(tokens)}, ${this.queue.length} waiting`;
  }

  // The time, what the model is doing, and what waits.
  status(): string {
    const said = [`time ${this.now}ms, the model is ${this.ends < 0 ? "idle" : `on a step until ${this.ends}ms`}`];
    if (this.batch.length) said.push(`on the model: ${this.batch.map((r) => `${r.id} ${r.sent}/${r.tokens}`).join(", ")}`);
    const waiting = this.queue.map((r) => `${r.id} from ${r.caller} for ${tokensOf(r.tokens)}, ${this.now - r.at}ms so far`);
    said.push(waiting.length ? `waiting: ${waiting.join("; ")}` : "nothing waits");
    return said.join("\n");
  }

  // The caller of a request goes away. A waiting request leaves the queue. A running one leaves the model: the step in
  // progress still costs its place, but from the next step the place is free. The other callers go on as before.
  cancel(name: string): string {
    const request = this.requests.find((r) => r.id === name);
    if (!request) return "usage: cancel <request>, such as cancel r2";
    if (request.state !== "waiting" && request.state !== "running") return `${name} is ${request.state}: nothing to cancel`;
    this.queue = this.queue.filter((r) => r !== request);
    this.batch = this.batch.filter((r) => r !== request);
    const was = request.state;
    request.state = "cancelled";
    if (was === "waiting") return `${name} cancelled: it never reached the model`;
    return `${name} cancelled after ${request.sent} of ${tokensOf(request.tokens)}: its place is free from the next step`;
  }

  // When the idle model starts its next step: at once while a batch runs or a full batch waits, else once the
  // oldest request has waited WAIT ms.
  startsAt(): number {
    if (this.batch.length || this.queue.length >= this.size) return this.now;
    return this.queue.length ? this.queue[0].at + WAIT : Infinity;
  }

  // Move the clock on to the time `to`. Gives back what happened on the way, a line each.
  advance(to: number): string[] {
    const said: string[] = [];
    for (;;) {
      const at = this.ends >= 0 ? this.ends : this.startsAt();
      if (at > to) break;
      this.now = Math.max(this.now, at);
      if (this.ends >= 0) this.end(said);
      else this.begin(said);
    }
    this.now = to;
    return said;
  }

  // The model starts a step. Before each step, the requests that wait join it while there is a free place.
  begin(said: string[]): void {
    for (const r of this.queue.filter((each) => this.now - each.at >= GIVE_UP)) {
      r.state = "timed out";
      said.push(`${this.now}ms: ${r.id} timed out: ${r.caller} waited ${this.now - r.at}ms, ${GIVE_UP} at most`);
    }
    this.queue = this.queue.filter((r) => r.state === "waiting");
    const joined: string[] = [];
    while (this.batch.length < this.size && this.queue.length) {
      const r = this.nextToJoin();
      this.queue = this.queue.filter((each) => each !== r);
      r.state = "running";
      this.batch.push(r);
      joined.push(r.id);
    }
    if (joined.length) said.push(`${this.now}ms: ${joined.join(", ")} ${joined.length === 1 ? "joins" : "join"}, ${this.batch.length} on the model`);
    if (!this.batch.length) return;
    this.places = this.batch.length;
    this.ends = this.now + STEP + EACH * this.places;
  }

  // The next request to join: the oldest of the caller with the fewest requests on the model. So a caller who sends
  // many requests at once cannot take every place while others wait.
  nextToJoin(): Request {
    const on = (caller: string) => this.batch.filter((r) => r.caller === caller).length;
    let best = this.queue[0];
    for (const r of this.queue) if (on(r.caller) < on(best.caller)) best = r;
    return best;
  }

  // A step ends: each request on the model gets one more token, sent to its caller at once. A request with all its
  // tokens is done.
  end(said: string[]): void {
    this.ends = -1;
    this.busy += STEP + EACH * this.places;
    this.paid += this.places;
    if (this.fails) return this.failed(said);
    const out: string[] = [];
    for (const r of this.batch) {
      r.sent += 1;
      r.first ??= this.now;
      if (r.sent === r.tokens) Object.assign(r, { state: "done", done: this.now });
      out.push(`${r.id} ${r.sent}/${r.tokens}${r.state === "done" ? " done" : ""}`);
    }
    this.used += out.length;
    if (out.length) said.push(`${this.now}ms: ${out.join(", ")}`);
    this.batch = this.batch.filter((r) => r.state === "running");
  }

  // The step failed, and no request on it got its token. One with no token yet goes back to the front of the queue
  // to run again: its caller has seen nothing. One whose caller has tokens already fails: a new reply would not
  // follow on from them. The queue is kept, and the model goes on with the next step.
  failed(said: string[]): void {
    this.fails = false;
    const what: string[] = [];
    for (const r of this.batch) {
      r.state = r.sent ? "failed" : "waiting";
      what.push(r.sent ? `${r.id} fails after ${r.sent} of ${tokensOf(r.tokens)}` : `${r.id} goes back to the front of the queue`);
    }
    said.push(`${this.now}ms: the model step failed: ${what.join("; ")}`);
    this.queue = [...this.batch.filter((r) => r.state === "waiting"), ...this.queue];
    this.batch = [];
  }

  // The numbers of a model server: how much it serves, and later how long callers wait.
  report(): string {
    const counts = new Map<string, number>();
    for (const r of this.requests) counts.set(r.state, (counts.get(r.state) ?? 0) + 1);
    const said = [`time ${this.now}ms: ${[...counts].map(([state, n]) => `${n} ${state}`).join(", ") || "no requests yet"}`];
    if (!this.now) return said.join("\n");
    const sent = this.requests.reduce((sum, r) => sum + r.sent, 0);
    said.push(`tokens a second: ${round(sent * 1000, this.now)} in all, from ${tokensOf(sent)} sent in ${this.now}ms`);
    const busy = `the model was busy ${this.busy}ms of ${this.now}ms: ${round(this.busy * 100, this.now)}%`;
    said.push(`${busy}, for ${this.paid} places in its steps, ${this.used} of them used`);
    const done = this.requests.filter((r) => r.state === "done");
    if (!done.length) return said.join("\n");
    const speed = afterFirst(done);
    said.push(`first token: ${spread(done.map((r) => (r.first as number) - r.at))}${speed ? `; after it, ${speed} tokens a second for one caller` : ""}`);
    said.push(`whole reply: ${spread(done.map((r) => (r.done as number) - r.at))}`);
    return said.join("\n");
  }
}

// The load compare sends: eight requests of different lengths, from three callers in turn.
const LOAD = [6, 2, 9, 4, 3, 8, 5, 1];

// The same load on four servers, with batches of 1, 2, 4 and 8, a request every `gap` ms. A line for each: how many
// were served, the tokens a second in all until the last reply ended, the tokens a second for one caller after its
// first token, and the average wait for the first token. A refused or timed out request is not served.
function compare(gap: number): string {
  const said: string[] = [];
  for (const size of [1, 2, 4, 8]) {
    const server = new Server(size);
    LOAD.forEach((tokens, i) => {
      server.advance(i * gap);
      server.send(["ana", "bob", "cy"][i % 3], tokens);
    });
    server.advance(60000);
    const done = server.requests.filter((r) => r.state === "done");
    const inAll = round(sum(done.map((r) => r.tokens)) * 1000, Math.max(...done.map((r) => r.done as number)));
    const first = round(sum(done.map((r) => (r.first as number) - r.at)), done.length);
    said.push(`batch of ${size}: ${done.length} of ${LOAD.length} served, ${inAll} tokens a second in all, ${afterFirst(done)} for one caller, first token after ${first}ms`);
  }
  return said.join("\n");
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
  if (name === "report") return server.report();
  if (name === "cancel") return rest.length === 1 ? server.cancel(rest[0]) : "usage: cancel <request>, such as cancel r2";
  if (name === "fail") {
    server.fails = true;
    return "the model step that ends next fails";
  }
  if (name === "compare") return rest.length === 0 ? compare(20) : ms >= 0 && ms <= 1000 ? compare(ms) : "usage: compare [ms], from 0 to 1000";
  if (name === "help") return HELP.join("\n");
  return `unknown command: ${name}. Type help for the list.`;
}

const server = new Server(SIZE);
console.log("server: ready. Type help for the commands.");
ask();
const input = createInterface({ input: process.stdin });
input.on("line", (line) => {
  const words = line.trim().split(/\s+/).filter((word) => word);
  if (words[0] === "exit") process.exit(0);
  if (words.length) console.log(run(words));
  ask();
});
