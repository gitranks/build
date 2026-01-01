// jobs: a job queue, written from nothing, with no library.
// You add jobs, and workers take them and do them, one at a time. Start it with: node jobs.ts
import * as fs from "node:fs";
import { createInterface } from "node:readline";

// The commands jobs knows, as help shows them.
const HELP = [
  "add <job>             add a job at the end of the queue",
  "status                list every job and where it is",
  "work [worker]         a worker takes the next job and does it",
  "dead                  list the jobs that failed too often",
  "tick <seconds>        move the clock on",
  "later <seconds> <job> add a job that waits before it is ready",
  "crash [worker]        a worker takes a job, does it and dies before it says so",
  "urgent <job>          add a job that goes before the others",
  "race                  two workers take a job at the same time",
  "every <seconds> <job> add the job again and again, every so many seconds",
  "schedules             list the schedules and when each one runs next",
  "stop <schedule>       stop a schedule, such as s1",
  "help                  this list",
  "exit                  stop jobs",
];

const TRIES = 3; // a job that fails this many times goes to the dead letters
const LEASE = 30; // the seconds a worker has to say how it went before its job comes back
const LIMIT = 5; // the most jobs to do at once: one more is refused

// A job, as the queue keeps it.
type Job = {
  id: string; // j1, j2 and on, in the order the jobs came
  name: string; // what to do, such as send email
  state: string; // where it is now, such as ready or done
  tries: number; // how many times a worker took it
  at: number; // the time from which it may run
  urgent: boolean; // an urgent job goes before the others
  worker?: string; // the worker that took it last
  until?: number; // the time by which that worker must say how it went
  error?: string; // why it failed last
};
const jobs = new Map<string, Job>(); // every job by its id, the oldest first
const worked = new Set<string>(); // the ids of the jobs whose work is done: the work looks here first

// A schedule: a job it adds again and again, every so many seconds.
type Schedule = {
  id: string; // s1, s2 and on
  name: string; // the job it adds, such as backup
  every: number; // the seconds between two runs
  next: number; // the time of its next run
  last?: string; // the id of the job it added last
  stopped?: boolean; // a stopped schedule adds nothing more
};
const schedules = new Map<string, Schedule>(); // every schedule by its id
let now = 0; // the clock, in seconds. It moves only when you tick, never by itself.

// The log: a file where every change is written down, one line of JSON each. --file picks another file.
const where = process.argv.indexOf("--file");
const FILE = where > 0 && process.argv[where + 1] ? process.argv[where + 1] : "jobs.log";

// Write one record at the end of the log: a job as it is now, the clock, or a job whose work is done.
function save(record: object): void {
  fs.appendFileSync(FILE, JSON.stringify(record) + "\n");
}

// Read the log from the start, record by record: the latest record of each job says where it is now.
function load(): void {
  if (!fs.existsSync(FILE)) return;
  let records = 0;
  for (const line of fs.readFileSync(FILE, "utf8").split("\n")) {
    if (!line) continue;
    const record = JSON.parse(line);
    if ("time" in record) now = record.time;
    else if ("worked" in record) worked.add(record.worked);
    else if ("every" in record) schedules.set(record.id, record);
    else jobs.set(record.id, record);
    records += 1;
  }
  if (records) console.log(`jobs: read ${records} ${records === 1 ? "record" : "records"} from the log`);
}

// A job still to do: ready, waiting for its time, or held by a worker.
const open = (job: Job) => job.state === "ready" || job.state === "running";

// Add a job at the end of the queue, with the next id.
function add(name: string, wait: number, urgent: boolean): string {
  for (const job of jobs.values()) if (open(job) && job.name === name) return `already in the queue as ${job.id}: ${name}`;
  if ([...jobs.values()].filter(open).length >= LIMIT) return `the queue is full, ${LIMIT} jobs to do: try again later`;
  const job: Job = { id: `j${jobs.size + 1}`, name, state: "ready", tries: 0, at: now + wait, urgent };
  jobs.set(job.id, job);
  save(job);
  return `added ${job.id}: ${name}${wait ? `, ready at ${job.at}s` : ""}${urgent ? ", urgent" : ""}`;
}

// The next job a worker should take: the oldest that is ready.
// Its time must have come, and an urgent job goes first.
function look(): Job | undefined {
  let next: Job | undefined;
  for (const job of jobs.values()) {
    if (job.state === "ready" && job.at <= now && (!next || (job.urgent && !next.urgent))) next = job;
  }
  return next;
}

// A worker claims a job. It checks that the job is still ready and claims it in one go, with nothing in between,
// so two workers can never both claim it: the second one is told no.
function claim(job: Job, worker: string): boolean {
  if (job.state !== "ready") return false;
  Object.assign(job, { state: "running", worker, until: now + LEASE, tries: job.tries + 1 });
  save(job);
  return true;
}

// What a worker says when it finds nothing to take: when the next job that waits is ready, if one waits.
function idle(): string {
  const times = [...jobs.values()].filter((job) => job.state === "ready").map((job) => job.at);
  return times.length ? `nothing ready: the next job is ready at ${Math.min(...times)}s` : "nothing to do";
}

// What a job does. This queue has no real work, so a job's name says how it goes: a name with flaky fails its
// first two tries, a name with broken fails every time, and any other job works.
function perform(job: Job): string {
  if (job.name.includes("broken")) return "it is broken";
  if (job.name.includes("flaky") && job.tries <= 2) return "the service did not answer";
  return "";
}

// How long a failed job waits: 5s, then twice as long each try, and a random part on top, up to as long again,
// so jobs that failed together do not all come back at once. The random part comes from the job's id and try,
// mixed as a random number generator does it: the same on every run, but spread out.
function backoff(job: Job): number {
  const wait = 5 * 2 ** (job.tries - 1);
  let n = Number(job.id.slice(1)) * 31 + job.tries;
  for (let i = 0; i < 3; i++) n = (n * 48271) % 2147483647;
  return wait + Math.floor((n * wait) / 2147483647);
}

// The worker does the job, then says how it went.
// A worker that dies says nothing, and the job stays with it.
function finish(job: Job, dies: boolean): string {
  if (worked.has(job.id)) {
    job.state = "done";
    save(job);
    return "its work was done before, so it is only marked done";
  }
  const error = perform(job);
  if (!error) {
    worked.add(job.id);
    save({ worked: job.id });
  }
  if (dies) return `${error ? `failed (${error})` : "did the work"}, then the worker died before it said so`;
  job.error = error;
  if (!error) job.state = "done";
  else if (job.tries >= TRIES) job.state = "dead";
  else Object.assign(job, { state: "ready", at: now + backoff(job) });
  save(job);
  if (!error) return "did the work, done";
  if (job.state === "dead") return `failed (${error}), try ${job.tries} of ${TRIES}: moved to the dead letters`;
  return `failed (${error}), try ${job.tries} of ${TRIES}: again at ${job.at}s`;
}

// A worker that saw a job tries to take it. When another worker was first, it looks once more.
function take(worker: string, seen: Job, said: string[]): Job | undefined {
  if (claim(seen, worker)) {
    said.push(`${worker} took ${seen.id}`);
    return seen;
  }
  const next = look();
  const got = next && claim(next, worker) ? next : undefined;
  said.push(`${worker} could not take ${seen.id}, ${got ? `so it looked again and took ${got.id}` : "and found nothing else"}`);
  return got;
}

// Two workers at once. Their turns come in a fixed order, so it goes the same way every time:
// w1 looks, w2 looks, w1 takes, w2 takes, w1 finishes, w2 finishes.
function race(): string {
  const first = look();
  const second = look();
  if (!first || !second) return idle();
  const said = [`w1 looks, then w2 looks: both see ${first.id}`];
  const one = take("w1", first, said);
  const two = take("w2", second, said);
  if (one) said.push(`w1 on ${one.id}: ${finish(one, false)}`);
  if (two) said.push(`w2 on ${two.id}: ${finish(two, false)}`);
  return said.join("\n");
}

// The clock moves on.
// A job whose worker said nothing for the whole lease comes back, for another worker, unless that was its
// last try: a job that kills every worker that takes it goes to the dead letters.
function tick(seconds: number): string {
  now += seconds;
  save({ time: now });
  const said = [`time ${now}s`];
  for (const job of jobs.values()) {
    if (job.state !== "running" || (job.until ?? 0) > now) continue;
    const last = job.tries >= TRIES;
    Object.assign(job, { state: last ? "dead" : "ready", error: `${job.worker} said nothing for ${LEASE}s` });
    save(job);
    said.push(`${job.id} ${last ? "moved to the dead letters" : "came back"}: ${job.error}`);
  }
  said.push(...due());
  return said.join("\n");
}

// Each schedule whose time has come adds its job, named with the time it was due, so each run is a job of its own.
function due(): string[] {
  const said: string[] = [];
  for (const each of schedules.values()) {
    if (each.stopped || each.next > now) continue;
    // The runs missed while the clock jumped are skipped: only the latest one that was due is added.
    const missed = Math.floor((now - each.next) / each.every);
    each.next += missed * each.every;
    const skipped = missed ? `, and skipped ${missed} older ${missed > 1 ? "runs" : "run"}` : "";
    // A run whose job from the last run is still to do is skipped, so two runs never overlap.
    const last = each.last ? jobs.get(each.last) : undefined;
    const id = `j${jobs.size + 1}`;
    if (last && open(last)) said.push(`${each.id}: skipped the run at ${each.next}s, since ${last.id} is still to do`);
    else said.push(`${each.id}: ${add(`${each.name} at ${each.next}s`, 0, false)}${skipped}`);
    if (jobs.has(id)) each.last = id;
    each.next += each.every;
    save(each);
  }
  return said;
}

// Every job, the oldest first, and where it is.
function status(): string {
  const said = [`time ${now}s`];
  for (const job of jobs.values()) {
    let state = job.state;
    if (state === "ready" && job.at > now) state = `waits until ${job.at}s`;
    else if (state === "ready" && job.urgent) state = "ready, urgent";
    else if (state === "running") state = `running on ${job.worker} until ${job.until}s`;
    said.push(`${job.id} ${state}: ${job.name}`);
  }
  return said.length > 1 ? said.join("\n") : `time ${now}s, no jobs yet`;
}

// The prompt jobs> shows only when you type at a terminal, not when another program sends the commands.
function ask(): void {
  if (process.stdin.isTTY) process.stdout.write("jobs> ");
}

// Run one command, its name and then its words, and give back the answer.
function run(words: string[]): string {
  const [name, ...rest] = words;
  const text = rest.join(" ");
  if (name === "add") return text ? add(text, 0, false) : "usage: add <job>";
  if (name === "status") return status();
  if (name === "work" || name === "crash") {
    const job = look();
    if (!job) return idle();
    const worker = rest[0] ?? "w1";
    claim(job, worker);
    return `${worker} took ${job.id} (${job.name}): ${finish(job, name === "crash")}`;
  }
  if (name === "dead") {
    const dead = [...jobs.values()].filter((job) => job.state === "dead");
    return dead.map((job) => `${job.id} ${job.name}: ${job.error}, ${job.tries} tries`).join("\n") || "no dead letters";
  }
  const seconds = /^[0-9]+$/.test(rest[0] ?? "") ? Number(rest[0]) : 0;
  if (name === "tick") return seconds > 0 && seconds <= 3600 ? tick(seconds) : "usage: tick <seconds>, from 1 to 3600";
  if (name === "later") return seconds > 0 && seconds <= 3600 && rest[1] ? add(rest.slice(1).join(" "), seconds, false) : "usage: later <seconds> <job>, from 1 to 3600";
  if (name === "every") {
    if (!(seconds > 0 && seconds <= 3600 && rest[1])) return "usage: every <seconds> <job>, from 1 to 3600";
    const each: Schedule = { id: `s${schedules.size + 1}`, name: rest.slice(1).join(" "), every: seconds, next: now + seconds };
    schedules.set(each.id, each);
    save(each);
    return `${each.id}: ${each.name}, every ${seconds}s, first at ${each.next}s`;
  }
  if (name === "schedules") {
    const said = [...schedules.values()].map((each) => `${each.id} ${each.stopped ? "stopped" : `every ${each.every}s, next at ${each.next}s`}: ${each.name}`);
    return said.join("\n") || "no schedules";
  }
  if (name === "stop") {
    const each = schedules.get(rest[0] ?? "");
    if (!each) return "usage: stop <schedule>, such as stop s1";
    if (each.stopped) return `${each.id} is stopped already`;
    each.stopped = true;
    save(each);
    return `stopped ${each.id}: ${each.name}`;
  }
  if (name === "urgent") return text ? add(text, 0, true) : "usage: urgent <job>";
  if (name === "race") return race();
  if (name === "help") return HELP.join("\n");
  return `unknown command: ${name}. Type help for the list.`;
}

load();
console.log("jobs: ready. Type help for the commands.");
ask();
const input = createInterface({ input: process.stdin });
input.on("line", (line) => {
  const words = line.trim().split(/\s+/).filter((word) => word);
  if (words[0] === "exit") process.exit(0);
  if (words.length) console.log(run(words));
  ask();
});
