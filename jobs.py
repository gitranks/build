# jobs: a job queue, written from nothing, with no library.
# You add jobs, and workers take them and do them, one at a time. Start it with: python jobs.py
import sys

# Read and write UTF-8 with plain line ends on every system, Windows too.
sys.stdin.reconfigure(encoding="utf-8")
sys.stdout.reconfigure(encoding="utf-8", newline="\n")

# The commands jobs knows, as help shows them.
HELP = [
    "add <job>             add a job at the end of the queue",
    "status                list every job and where it is",
    "work [worker]         a worker takes the next job and does it",
    "help                  this list",
    "exit                  stop jobs",
]

# A job, as the queue keeps it: a dict with
#   id: j1, j2 and on, in the order the jobs came
#   name: what to do, such as send email
#   state: where it is now, such as ready or done
jobs = {}  # every job by its id, the oldest first


# Add a job at the end of the queue, with the next id.
def add(name):
    job = {"id": f"j{len(jobs) + 1}", "name": name, "state": "ready"}
    jobs[job["id"]] = job
    return f"added {job['id']}: {name}"


# The next job a worker should take: the oldest that is ready.
def look():
    for job in jobs.values():
        if job["state"] == "ready":
            return job
    return None


# A worker claims a job: it is running from now on.
def claim(job):
    job["state"] = "running"


# The worker does the job, then says how it went.
def finish(job):
    job["state"] = "done"
    return "did the work, done"


# Every job, the oldest first, and where it is.
def status():
    said = []
    for job in jobs.values():
        said.append(f"{job['id']} {job['state']}: {job['name']}")
    return "\n".join(said) or "no jobs yet"


# Run one command, its name and then its words, and give back the answer.
def run(words):
    name, rest = words[0], words[1:]
    text = " ".join(rest)
    if name == "add":
        return add(text) if text else "usage: add <job>"
    if name == "status":
        return status()
    if name == "work":
        job = look()
        if not job:
            return "nothing to do"
        worker = rest[0] if rest else "w1"
        claim(job)
        return f"{worker} took {job['id']} ({job['name']}): {finish(job)}"
    if name == "help":
        return "\n".join(HELP)
    return f"unknown command: {name}. Type help for the list."


print("jobs: ready. Type help for the commands.")
while True:
    try:
        # The prompt jobs> shows only when you type at a terminal, not when another program sends the commands.
        line = input("jobs> " if sys.stdin.isatty() else "")
    except EOFError:  # the input has ended
        break
    words = line.split()
    if words[:1] == ["exit"]:
        break
    if words:
        print(run(words))
