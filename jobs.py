# jobs: a job queue, written from nothing, with no library.
# You add jobs, and workers take them and do them, one at a time. Start it with: python jobs.py
import json
import os
import sys

# Read and write UTF-8 with plain line ends on every system, Windows too.
sys.stdin.reconfigure(encoding="utf-8")
sys.stdout.reconfigure(encoding="utf-8", newline="\n")

# The commands jobs knows, as help shows them.
HELP = [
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
]

TRIES = 3  # a job that fails this many times goes to the dead letters
LEASE = 30  # the seconds a worker has to say how it went before its job comes back
LIMIT = 5  # the most jobs to do at once: one more is refused

# A job, as the queue keeps it: a dict with
#   id: j1, j2 and on, in the order the jobs came
#   name: what to do, such as send email
#   state: where it is now, such as ready or done
#   tries: how many times a worker took it
#   at: the time from which it may run
#   urgent: an urgent job goes before the others
#   worker: the worker that took it last
#   until: the time by which that worker must say how it went
#   error: why it failed last
jobs = {}  # every job by its id, the oldest first
worked = set()  # the ids of the jobs whose work is done: the work looks here first

# A schedule, a job it adds again and again, every so many seconds: a dict with
#   id: s1, s2 and on
#   name: the job it adds, such as backup
#   every: the seconds between two runs
#   next: the time of its next run
#   last: the id of the job it added last
#   stopped: a stopped schedule adds nothing more
schedules = {}  # every schedule by its id
now = 0  # the clock, in seconds. It moves only when you tick, never by itself.

# The log: a file where every change is written down, one line of JSON each. --file picks another file.
FILE = sys.argv[sys.argv.index("--file") + 1] if "--file" in sys.argv[1:-1] else "jobs.log"


# Write one record at the end of the log: a job as it is now, the clock, or a job whose work is done.
def save(record):
    with open(FILE, "a", encoding="utf-8", newline="\n") as log:
        log.write(json.dumps(record, ensure_ascii=False, separators=(",", ":")) + "\n")


# Read the log from the start, record by record: the latest record of each job says where it is now.
def load():
    global now
    if not os.path.exists(FILE):
        return
    records = 0
    with open(FILE, encoding="utf-8") as log:
        for line in log.read().split("\n"):
            if not line:
                continue
            record = json.loads(line)
            if "time" in record:
                now = record["time"]
            elif "worked" in record:
                worked.add(record["worked"])
            elif "every" in record:
                schedules[record["id"]] = record
            else:
                jobs[record["id"]] = record
            records += 1
    if records:
        print(f"jobs: read {records} " + ("record" if records == 1 else "records") + " from the log")


# A job still to do: ready, waiting for its time, or held by a worker.
def is_open(job):
    return job["state"] in ("ready", "running")


# Add a job at the end of the queue, with the next id.
def add(name, wait, urgent):
    for job in jobs.values():
        if is_open(job) and job["name"] == name:
            return f"already in the queue as {job['id']}: {name}"
    if len([job for job in jobs.values() if is_open(job)]) >= LIMIT:
        return f"the queue is full, {LIMIT} jobs to do: try again later"
    job = {"id": f"j{len(jobs) + 1}", "name": name, "state": "ready", "tries": 0, "at": now + wait, "urgent": urgent}
    jobs[job["id"]] = job
    save(job)
    return f"added {job['id']}: {name}" + (f", ready at {job['at']}s" if wait else "") + (", urgent" if urgent else "")


# The next job a worker should take: the oldest that is ready.
# Its time must have come, and an urgent job goes first.
def look():
    found = None
    for job in jobs.values():
        if job["state"] == "ready" and job["at"] <= now and (not found or (job["urgent"] and not found["urgent"])):
            found = job
    return found


# A worker claims a job. It checks that the job is still ready and claims it in one go, with nothing in between,
# so two workers can never both claim it: the second one is told no.
def claim(job, worker):
    if job["state"] != "ready":
        return False
    job.update(state="running", worker=worker, until=now + LEASE, tries=job["tries"] + 1)
    save(job)
    return True


# What a worker says when it finds nothing to take: when the next job that waits is ready, if one waits.
def idle():
    times = [job["at"] for job in jobs.values() if job["state"] == "ready"]
    return f"nothing ready: the next job is ready at {min(times)}s" if times else "nothing to do"


# What a job does. This queue has no real work, so a job's name says how it goes: a name with flaky fails its
# first two tries, a name with broken fails every time, and any other job works.
def perform(job):
    if "broken" in job["name"]:
        return "it is broken"
    if "flaky" in job["name"] and job["tries"] <= 2:
        return "the service did not answer"
    return ""


# How long a failed job waits: 5s, then twice as long each try, and a random part on top, up to as long again,
# so jobs that failed together do not all come back at once. The random part comes from the job's id and try,
# mixed as a random number generator does it: the same on every run, but spread out.
def backoff(job):
    wait = 5 * 2 ** (job["tries"] - 1)
    n = int(job["id"][1:]) * 31 + job["tries"]
    for _ in range(3):
        n = (n * 48271) % 2147483647
    return wait + n * wait // 2147483647


# The worker does the job, then says how it went.
# A worker that dies says nothing, and the job stays with it.
def finish(job, dies):
    if job["id"] in worked:
        job["state"] = "done"
        save(job)
        return "its work was done before, so it is only marked done"
    error = perform(job)
    if not error:
        worked.add(job["id"])
        save({"worked": job["id"]})
    if dies:
        return (f"failed ({error})" if error else "did the work") + ", then the worker died before it said so"
    job["error"] = error
    if not error:
        job["state"] = "done"
    elif job["tries"] >= TRIES:
        job["state"] = "dead"
    else:
        job.update(state="ready", at=now + backoff(job))
    save(job)
    if not error:
        return "did the work, done"
    if job["state"] == "dead":
        return f"failed ({error}), try {job['tries']} of {TRIES}: moved to the dead letters"
    return f"failed ({error}), try {job['tries']} of {TRIES}: again at {job['at']}s"


# A worker that saw a job tries to take it. When another worker was first, it looks once more.
def take(worker, seen, said):
    if claim(seen, worker):
        said.append(f"{worker} took {seen['id']}")
        return seen
    found = look()
    got = found if found and claim(found, worker) else None
    said.append(f"{worker} could not take {seen['id']}, " + (f"so it looked again and took {got['id']}" if got else "and found nothing else"))
    return got


# Two workers at once. Their turns come in a fixed order, so it goes the same way every time:
# w1 looks, w2 looks, w1 takes, w2 takes, w1 finishes, w2 finishes.
def race():
    first = look()
    second = look()
    if not first or not second:
        return idle()
    said = [f"w1 looks, then w2 looks: both see {first['id']}"]
    one = take("w1", first, said)
    two = take("w2", second, said)
    if one:
        said.append(f"w1 on {one['id']}: {finish(one, False)}")
    if two:
        said.append(f"w2 on {two['id']}: {finish(two, False)}")
    return "\n".join(said)


# The clock moves on.
# A job whose worker said nothing for the whole lease comes back, for another worker, unless that was its
# last try: a job that kills every worker that takes it goes to the dead letters.
def tick(seconds):
    global now
    now += seconds
    save({"time": now})
    said = [f"time {now}s"]
    for job in jobs.values():
        if job["state"] != "running" or job["until"] > now:
            continue
        last = job["tries"] >= TRIES
        job.update(state="dead" if last else "ready", error=f"{job['worker']} said nothing for {LEASE}s")
        save(job)
        said.append(f"{job['id']} " + ("moved to the dead letters" if last else "came back") + f": {job['error']}")
    said += due()
    return "\n".join(said)


# Each schedule whose time has come adds its job, named with the time it was due, so each run is a job of its own.
def due():
    said = []
    for each in schedules.values():
        if each.get("stopped") or each["next"] > now:
            continue
        # The runs missed while the clock jumped are skipped: only the latest one that was due is added.
        missed = (now - each["next"]) // each["every"]
        each["next"] += missed * each["every"]
        skipped = f", and skipped {missed} older " + ("runs" if missed > 1 else "run") if missed else ""
        # A run whose job from the last run is still to do is skipped, so two runs never overlap.
        last = jobs.get(each.get("last", ""))
        new = f"j{len(jobs) + 1}"
        if last and is_open(last):
            said.append(f"{each['id']}: skipped the run at {each['next']}s, since {last['id']} is still to do")
        else:
            said.append(f"{each['id']}: " + add(f"{each['name']} at {each['next']}s", 0, False) + skipped)
        if new in jobs:
            each["last"] = new
        each["next"] += each["every"]
        save(each)
    return said


# Every job, the oldest first, and where it is.
def status():
    said = [f"time {now}s"]
    for job in jobs.values():
        state = job["state"]
        if state == "ready" and job["at"] > now:
            state = f"waits until {job['at']}s"
        elif state == "ready" and job["urgent"]:
            state = "ready, urgent"
        elif state == "running":
            state = f"running on {job['worker']} until {job['until']}s"
        said.append(f"{job['id']} {state}: {job['name']}")
    return "\n".join(said) if len(said) > 1 else f"time {now}s, no jobs yet"


# Run one command, its name and then its words, and give back the answer.
def run(words):
    name, rest = words[0], words[1:]
    text = " ".join(rest)
    if name == "add":
        return add(text, 0, False) if text else "usage: add <job>"
    if name == "status":
        return status()
    if name in ("work", "crash"):
        job = look()
        if not job:
            return idle()
        worker = rest[0] if rest else "w1"
        claim(job, worker)
        return f"{worker} took {job['id']} ({job['name']}): {finish(job, name == 'crash')}"
    if name == "dead":
        dead = [f"{job['id']} {job['name']}: {job['error']}, {job['tries']} tries" for job in jobs.values() if job["state"] == "dead"]
        return "\n".join(dead) or "no dead letters"
    seconds = int(rest[0]) if rest and rest[0].isascii() and rest[0].isdigit() else 0
    if name == "tick":
        return tick(seconds) if 0 < seconds <= 3600 else "usage: tick <seconds>, from 1 to 3600"
    if name == "later":
        return add(" ".join(rest[1:]), seconds, False) if 0 < seconds <= 3600 and rest[1:] else "usage: later <seconds> <job>, from 1 to 3600"
    if name == "urgent":
        return add(text, 0, True) if text else "usage: urgent <job>"
    if name == "every":
        if not (0 < seconds <= 3600 and rest[1:]):
            return "usage: every <seconds> <job>, from 1 to 3600"
        each = {"id": f"s{len(schedules) + 1}", "name": " ".join(rest[1:]), "every": seconds, "next": now + seconds}
        schedules[each["id"]] = each
        save(each)
        return f"{each['id']}: {each['name']}, every {seconds}s, first at {each['next']}s"
    if name == "schedules":
        said = [f"{each['id']} " + ("stopped" if each.get("stopped") else f"every {each['every']}s, next at {each['next']}s") + f": {each['name']}" for each in schedules.values()]
        return "\n".join(said) or "no schedules"
    if name == "stop":
        each = schedules.get(rest[0] if rest else "")
        if not each:
            return "usage: stop <schedule>, such as stop s1"
        if each.get("stopped"):
            return f"{each['id']} is stopped already"
        each["stopped"] = True
        save(each)
        return f"stopped {each['id']}: {each['name']}"
    if name == "race":
        return race()
    if name == "help":
        return "\n".join(HELP)
    return f"unknown command: {name}. Type help for the list."


load()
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
