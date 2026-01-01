// limiter: a rate limiter, written from nothing, with no library.
// You type hit alice, and it answers allowed or denied. Start it with: node limiter.ts
import { createInterface } from "node:readline";

// The commands the limiter knows, as help shows them.
const HELP = [
  "hit <key> [cost]      one request from the key, worth cost hits: allowed or denied",
  "hits <key> <count>    many requests from the key, all at the same moment",
  "use <algorithm>       count with another algorithm, such as use log",
  "plan <key> <plan>     put the key on a plan: free or pro",
  "keys                  count the keys the limiter keeps",
  "compare [bursts]      the same bursts through every algorithm",
  "on <server> hit ...   send hit or hits through server a or b",
  "store [down|up]       count what the shared store holds, or take it down or up",
  "fail open|closed      what a server does when the store is down",
  "race <key>            two servers take a hit from the key at the same moment",
  "wait <seconds>        move the clock on, such as wait 2.5",
  "time                  say what the clock reads",
  "reset                 set the clock back to 0s and forget every key",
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

// A rule: at most limit hits in a window of so many milliseconds. An answer: allowed or not, and what to say.
type Rule = { limit: number; window: number };
type Answer = [boolean, string];

// The plans, each with its rule. A key is on free until plan puts it on another.
const PLANS: Record<string, Rule> = { free: { limit: 5, window: 10000 }, pro: { limit: 20, window: 10000 } };
const plans = new Map<string, string>();
const ruleOf = (key: string): Rule => PLANS[plans.get(key) ?? "free"];

// Fixed window: count the hits in windows of the rule's length: 0s to 10s, then 10s to 20s, and on.
const windows = new Map<string, { start: number; count: number }>();
function fixed(key: string, rule: Rule, cost: number): Answer {
  const start = now - (now % rule.window);
  let w = windows.get(key);
  if (!w || w.start !== start) windows.set(key, (w = { start, count: 0 }));
  const where = `in the window ${secs(start)} to ${secs(start + rule.window)}`;
  if (w.count + cost > rule.limit) return [false, `try again in ${secs(start + rule.window - now)}`];
  w.count += cost;
  return [true, `${w.count} of ${rule.limit} ${where}`];
}

// Sliding window log: note when each hit came, and count the ones of the last 10s, wherever that window starts.
const logs = new Map<string, number[]>();
function log(key: string, rule: Rule, cost: number): Answer {
  const times = (logs.get(key) ?? []).filter((time) => time > now - rule.window);
  logs.set(key, times);
  const where = `in the last ${secs(rule.window)}`;
  // A hit worth 3 needs 3 places: it waits for the third of the hits that must leave.
  const leave = times.length + cost - rule.limit;
  if (leave > 0) return [false, `try again in ${secs(times[leave - 1] + rule.window - now)}`];
  for (let i = 0; i < cost; i++) times.push(now);
  return [true, `${times.length} of ${rule.limit} ${where}`];
}

// Sliding window counter: two counts for each key, this window's and the one before. The one before counts only for
// the part of it still inside the last 10s. Two numbers in place of a log: close to it, but not exact.
const pairs = new Map<string, { start: number; before: number; count: number }>();
function sliding(key: string, rule: Rule, cost: number): Answer {
  const size = rule.window;
  const start = now - (now % size);
  let p = pairs.get(key) ?? { start, before: 0, count: 0 };
  if (p.start !== start) p = { start, before: p.start === start - size ? p.count : 0, count: 0 };
  pairs.set(key, p);
  // The hits of the last 10s times the window's size, so the sum is a whole number: nothing to round.
  const used = p.before * (size - (now - start)) + p.count * size;
  if (used + cost * size > rule.limit * size) {
    // There is room later in this window, as the one before weighs less, or else in the next window.
    const [before, count, at] = p.count + cost <= rule.limit ? [p.before, p.count, start] : [p.count, 0, start + size];
    return [false, `try again in ${secs(at + size - Math.floor(((rule.limit - count - cost) * size) / before) - now)}`];
  }
  p.count += cost;
  return [true, `about ${Math.floor(((used + cost * size) * 1000) / size) / 1000} of ${rule.limit} in the last ${secs(size)}`];
}

// Token bucket: each key has a bucket of 5 tokens that refills at 5 tokens each 10s, one every 2s. A hit takes a
// token, and an empty bucket says no. A token is counted as 10000 units, so the sums stay whole numbers.
const buckets = new Map<string, { units: number; at: number }>();
function bucket(key: string, rule: Rule, cost: number): Answer {
  const full = rule.limit * rule.window;
  const b = buckets.get(key) ?? { units: full, at: now };
  b.units = Math.min(full, b.units + (now - b.at) * rule.limit);
  b.at = now;
  buckets.set(key, b);
  const need = cost * rule.window;
  if (b.units < need) return [false, `try again in ${secs(Math.ceil((need - b.units) / rule.limit))}`];
  b.units -= need;
  const left = Math.floor((b.units * 1000) / rule.window);
  return [true, left ? `${left / 1000} of ${rule.limit} tokens left` : "the bucket is empty now"];
}

// Leaky bucket: hits wait in a queue that lets one out every 2s, a steady flow. A full queue says no. For each key
// it keeps one number: when its queue is empty again.
const queues = new Map<string, number>();
function leaky(key: string, rule: Rule, cost: number): Answer {
  const gap = Math.floor(rule.window / rule.limit);
  const out = Math.max(now, queues.get(key) ?? now); // when this hit goes out
  const over = out - now + cost * gap - rule.limit * gap;
  if (over > 0) return [false, `the queue is full, try again in ${secs(over)}`];
  queues.set(key, out + cost * gap);
  return [true, out === now ? "goes out now" : `waits in the queue, goes out at ${secs(out)}`];
}

// The algorithms by name, each with what it is called, and the one in use.
const ALGORITHMS: Record<string, [string, (key: string, rule: Rule, cost: number) => Answer]> = {
  fixed: ["the fixed window", fixed],
  log: ["the sliding window log", log],
  sliding: ["the sliding window counter", sliding],
  bucket: ["the token bucket", bucket],
  leaky: ["the leaky bucket", leaky],
};
let using = "fixed";

// One hit from a key: what the limiter answers.
function take(key: string, cost: number): Answer {
  const rule = ruleOf(key);
  if (cost > rule.limit) return [false, `it costs ${cost}, more than the limit of ${rule.limit}`];
  if (server) return hitOn(server, key, rule, cost);
  return ALGORITHMS[using][1](key, rule, cost);
}

// Forget each key that is back to where a new key starts: keeping it would only use memory.
function forget(): void {
  for (const [key, w] of windows) if (now >= w.start + ruleOf(key).window) windows.delete(key);
  for (const [key, times] of logs) if (times.every((time) => time <= now - ruleOf(key).window)) logs.delete(key);
  for (const [key, p] of pairs) if (now >= p.start + 2 * ruleOf(key).window) pairs.delete(key);
  for (const [key, b] of buckets) {
    const rule = ruleOf(key);
    if (b.units + (now - b.at) * rule.limit >= rule.limit * rule.window) buckets.delete(key);
  }
  for (const [key, out] of queues) if (out <= now) queues.delete(key);
}

// Send the same bursts through every algorithm, on the free plan, each on a key of its own that is forgotten after.
// A burst such as 10@9.5 is 10 hits at 9.5s, on a clock of its own that starts at 0s.
function compare(bursts: string[]): string {
  const parsed = (bursts.length ? bursts : ["10@9", "10@11", "10@19"]).map((burst) => {
    const match = /^([0-9]{1,3})@(.*)$/.exec(burst);
    return [match ? Number(match[1]) : 0, parseSeconds(match?.[2]) ?? -1];
  });
  if (parsed.some(([count, at], i) => count < 1 || at < (i ? parsed[i - 1][1] : 0))) {
    return "usage: compare [bursts], such as compare 10@9.5 10@10.5: count@seconds, in time order";
  }
  const saved = now;
  const said = Object.entries(ALGORITHMS).map(([name, [, limiter]]) => {
    const key = `compare ${name}`; // a key with a space, which no hit typed at the prompt can have
    const allowed = parsed.map(([count, at]) => {
      now = at;
      let yes = 0;
      for (let i = 0; i < count; i++) if (limiter(key, PLANS.free, 1)[0]) yes += 1;
      return yes;
    });
    for (const map of [windows, logs, pairs, buckets, queues]) map.delete(key);
    return `${name} ${allowed.map((yes) => yes || "none").join(", ")}`;
  });
  now = saved;
  return `allowed in each burst: ${said.join("; ")}`;
}

// A store that servers share, as Redis would be: counts by name, behind a few calls.
class Store {
  // Each count with the time it expires, as Redis keeps a time to live: an expired count reads as nothing.
  counts = new Map<string, [number, number]>();
  get(name: string): number {
    const [value, until] = this.counts.get(name) ?? [0, 0];
    if (now < until) return value;
    this.counts.delete(name);
    return 0;
  }
  set(name: string, value: number, until: number): void { this.counts.set(name, [value, until]); }
  held(): number {
    for (const name of [...this.counts.keys()]) this.get(name); // reading an expired count drops it
    return this.counts.size;
  }
  // Check and add in one step: nothing else runs in the store between the two, as with a script in Redis.
  add(name: string, cost: number, limit: number, until: number): number | null {
    const count = this.get(name) + cost;
    if (count > limit) return null;
    this.set(name, count, until);
    return count;
  }
  down = false;
}

// Two servers behind a load balancer, counting with a fixed window. One program plays both, so we choose the order.
const shared = new Store();
const SERVERS: Record<string, Store> = { a: shared, b: shared }; // one store for both
let server = ""; // the server a hit goes through, or "" for the limiter's own algorithms
let failOpen = true; // what a server does with a hit when it can not reach the store

// A hit on a server: one call to the store, which checks and adds at once.
function hitOn(on: string, key: string, rule: Rule, cost: number): Answer {
  const start = now - (now % rule.window);
  if (SERVERS[on].down) return [failOpen, `the store is down, so ${on} fails ${failOpen ? "open" : "closed"}`];
  const count = SERVERS[on].add(`${key} ${start}`, cost, rule.limit, start + rule.window); // gone with its window
  if (count === null) return [false, `try again in ${secs(start + rule.window - now)}`];
  return [true, `${count} of ${rule.limit} in the window ${secs(start)} to ${secs(start + rule.window)}`];
}

// Two servers take a hit from the same key at the same moment. The store runs one whole call, then the other.
function race(key: string): string {
  const rule = ruleOf(key);
  const [a, b] = [hitOn("a", key, rule, 1), hitOn("b", key, rule, 1)];
  const said = (ok: boolean) => (ok ? "allowed" : "denied");
  return `a: ${said(a[0])}, ${a[1]}; b: ${said(b[0])}, ${b[1]}`;
}

// The prompt limiter> shows only when you type at a terminal, not when another program sends the commands.
function ask(): void {
  if (process.stdin.isTTY) process.stdout.write("limiter> ");
}

// Run one command, its name and then its words, and give back the answer: always one line.
function run(words: string[]): string {
  const [name, word, more] = words;
  if (name === "wait") {
    const ms = parseSeconds(word);
    if (ms === null) return "usage: wait <seconds>, such as wait 2.5";
    now += ms;
    forget();
    return `the clock is at ${secs(now)}`;
  }
  if (name === "time") return `the clock is at ${secs(now)}`;
  if (name === "reset") {
    now = 0;
    windows.clear();
    logs.clear();
    pairs.clear();
    buckets.clear();
    queues.clear();
    plans.clear();
    shared.counts.clear();
    return "the clock is at 0s, and every key is forgotten";
  }
  if (name === "hit") {
    const cost = more === undefined ? 1 : /^[0-9]{1,4}$/.test(more) ? Number(more) : 0;
    if (!word || cost < 1) return "usage: hit <key> [cost], a cost being a whole number from 1";
    const [ok, said] = take(word, cost);
    return `${ok ? "allowed" : "denied"}, ${said}`;
  }
  if (name === "hits") {
    const count = /^[0-9]{1,4}$/.test(more ?? "") ? Number(more) : 0;
    if (!word || count < 1 || count > 1000) return "usage: hits <key> <count>, a count from 1 to 1000";
    let allowed = 0;
    for (let i = 0; i < count; i++) {
      if (take(word, 1)[0]) allowed += 1;
    }
    return `${word}: ${allowed || "none"} allowed, ${count - allowed || "none"} denied`;
  }
  if (name === "use") {
    if (!word || !Object.hasOwn(ALGORITHMS, word)) return `usage: use <algorithm>, one of ${Object.keys(ALGORITHMS).join(", ")}`;
    using = word;
    return `using ${ALGORITHMS[word][0]}`;
  }
  if (name === "plan") {
    if (!word || !more || !Object.hasOwn(PLANS, more)) return "usage: plan <key> <plan>, a plan being free or pro";
    plans.set(word, more);
    return `${word} is on ${more}: ${PLANS[more].limit} hits each ${secs(PLANS[more].window)}`;
  }
  if (name === "keys") {
    const kept = { fixed: windows, log: logs, sliding: pairs, bucket: buckets, leaky: queues };
    const held = Object.entries(kept).filter(([, map]) => map.size).map(([what, map]) => `${what} ${map.size}`);
    return held.length ? `keys kept: ${held.join(", ")}` : "no keys kept";
  }
  if (name === "compare") return compare(words.slice(1));
  if (name === "on") {
    if (!Object.hasOwn(SERVERS, word) || !["hit", "hits"].includes(more)) return "usage: on <server> hit <key>, or hits, a server being a or b";
    server = word;
    const answer = run(words.slice(2));
    server = "";
    return `${word}: ${answer}`;
  }
  if (name === "store") {
    if (word === "down" || word === "up") shared.down = word === "down";
    else if (word) return "usage: store, store down or store up";
    if (shared.down) return "the store is down";
    const held = shared.held();
    return held ? `the store holds ${held} ${held === 1 ? "count" : "counts"}` : "the store holds no counts";
  }
  if (name === "race") return word ? race(word) : "usage: race <key>";
  if (name === "fail") {
    if (word !== "open" && word !== "closed") return "usage: fail open or fail closed";
    failOpen = word === "open";
    return `when the store is down, the servers fail ${word}`;
  }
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
