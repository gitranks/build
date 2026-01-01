// jobs: a job queue, written from nothing, with no library.
// You add jobs, and workers take them and do them, one at a time. Start it with: node jobs.ts
import { createInterface } from "node:readline";

// The commands jobs knows, as help shows them.
const HELP = [
  "add <job>             add a job at the end of the queue",
  "status                list every job and where it is",
  "work [worker]         a worker takes the next job and does it",
  "help                  this list",
  "exit                  stop jobs",
];

// A job, as the queue keeps it.
type Job = {
  id: string; // j1, j2 and on, in the order the jobs came
  name: string; // what to do, such as send email
  state: string; // where it is now, such as ready or done
  tries: number; // how many times a worker took it
};
const jobs = new Map<string, Job>(); // every job by its id, the oldest first

// Add a job at the end of the queue, with the next id.
function add(name: string): string {
  const job: Job = { id: `j${jobs.size + 1}`, name, state: "ready", tries: 0 };
  jobs.set(job.id, job);
  return `added ${job.id}: ${name}`;
}

// The next job a worker should take: the oldest that is ready.
function look(): Job | undefined {
  for (const job of jobs.values()) {
    if (job.state === "ready") return job;
  }
}

// A worker claims a job: it is running from now on.
function claim(job: Job): void {
  Object.assign(job, { state: "running", tries: job.tries + 1 });
}

// What a job does. This queue has no real work, so a job's name says how it goes: a name with flaky fails its
// first two tries, a name with broken fails every time, and any other job works.
function perform(job: Job): string {
  if (job.name.includes("broken")) return "it is broken";
  if (job.name.includes("flaky") && job.tries <= 2) return "the service did not answer";
  return "";
}

// The worker does the job, then says how it went.
function finish(job: Job): string {
  const error = perform(job);
  if (!error) job.state = "done";
  else job.state = "ready";
  if (!error) return "did the work, done";
  return `failed (${error}), try ${job.tries}: back in the queue`;
}

// Every job, the oldest first, and where it is.
function status(): string {
  const said: string[] = [];
  for (const job of jobs.values()) {
    said.push(`${job.id} ${job.state}: ${job.name}`);
  }
  return said.join("\n") || "no jobs yet";
}

// The prompt jobs> shows only when you type at a terminal, not when another program sends the commands.
function ask(): void {
  if (process.stdin.isTTY) process.stdout.write("jobs> ");
}

// Run one command, its name and then its words, and give back the answer.
function run(words: string[]): string {
  const [name, ...rest] = words;
  const text = rest.join(" ");
  if (name === "add") return text ? add(text) : "usage: add <job>";
  if (name === "status") return status();
  if (name === "work") {
    const job = look();
    if (!job) return "nothing to do";
    const worker = rest[0] ?? "w1";
    claim(job);
    return `${worker} took ${job.id} (${job.name}): ${finish(job)}`;
  }
  if (name === "help") return HELP.join("\n");
  return `unknown command: ${name}. Type help for the list.`;
}

console.log("jobs: ready. Type help for the commands.");
ask();
const input = createInterface({ input: process.stdin });
input.on("line", (line) => {
  const words = line.trim().split(/\s+/).filter((word) => word);
  if (words[0] === "exit") process.exit(0);
  if (words.length) console.log(run(words));
  ask();
});
