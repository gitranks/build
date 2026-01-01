# The quiet check of a step: it starts jobs a few times, each time with commands made from the seed and a log
# file of its own, and prints what jobs answered. It decides nothing: GitRanks compares the print with what it
# expects. jobs has no real clock and no real workers running at once, so every run goes the same way.
import hashlib
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time

sys.stdout.reconfigure(encoding="utf-8", newline="\n")
step = sys.argv[1] if len(sys.argv) > 1 else ""
n = 1
for ch in sys.argv[2] if len(sys.argv) > 2 else "1":
    n = (n * 31 + ord(ch)) % 2147483647


def pick(options):
    global n
    n = (n * 48271) % 2147483647 or 1
    return options[n % len(options)]


said = []  # each line to print, with the step it is about, or "always"
folder = tempfile.mkdtemp(prefix="jobs-check-")
ENV = {**os.environ, "PYTHONIOENCODING": "utf-8"}
logs = 0


def cut(line):
    line = re.sub(r"""(['"])[^'"]*[\\/]([^\\/'"]*)\1""", r"\1\2\1", line)
    return re.sub(r"(?:[A-Za-z]:)?[\\/]\S*[\\/]([^\\/\s]+)", r"\1", line)


runs = []  # in order: each run of jobs, or a log to read once the runs are done


# A run of jobs with a log file, these commands sent to it. Runs with a log of their own may go side by side;
# runs that share a log go one after another, in order. What each printed is read in order at the end.
def session(about, commands, log=None):
    global logs
    if log is None:
        logs += 1
        log = f"run{logs}.log"
    runs.append({"about": about, "commands": commands, "log": os.path.join(folder, log)})


# Start jobs once and send it the commands. Files, not pipes: a program jobs started and left running can not
# keep the check waiting.
def start(run, timeout):
    out, err = tempfile.TemporaryFile(), tempfile.TemporaryFile()
    proc = subprocess.Popen([sys.executable, "jobs.py", "--file", run["log"]], stdin=subprocess.PIPE, stdout=out, stderr=err, env=ENV)
    try:
        proc.stdin.write("".join(command + "\n" for command in run["commands"]).encode())
        proc.stdin.close()
    except OSError:
        pass
    return {"proc": proc, "files": (out, err), "until": time.monotonic() + timeout}


# Whether a started run has ended: then its code (None when it did not stop in time), its output and its errors.
def ended(started):
    proc = started["proc"]
    if proc.poll() is None:
        if time.monotonic() < started["until"]:
            return None
        proc.kill()
        proc.wait()
        code = None
    else:
        code = proc.returncode
    texts = []
    for file in started["files"]:
        file.seek(0)
        texts.append(file.read().decode("utf-8", "replace"))
        file.close()
    return {"code": code, "stdout": texts[0], "stderr": texts[1]}


def crashed(result):
    return any(line[:1].isalpha() and "Error" in line.split(":")[0] for line in result["stderr"].splitlines())


# Every run, 4 at a time at most. All of them together get 25 seconds, and each run 5 seconds: a jobs that
# crashes or does not stop starts no new run, since the next runs would fail the same way.
def run_all():
    deadline = time.monotonic() + 25
    chains = []
    for run in runs:
        if "commands" not in run:
            continue
        chain = next((each for each in chains if each[0]["log"] == run["log"]), None)
        if chain:
            chain.append(run)
        else:
            chains.append([run])
    lanes = max(2, min(4, os.cpu_count() or 2))
    active = []  # each: the chain, the place of its run, and the started run
    failed = False
    while chains or active:
        while chains and not failed and len(active) < lanes:
            chain = chains.pop(0)
            timeout = min(5, deadline - time.monotonic())
            if timeout >= 0.5:
                active.append([chain, 0, start(chain[0], timeout)])
        if not active:
            break
        time.sleep(0.005)
        for each in list(active):
            chain, place, started = each
            result = ended(started)
            if result is None:
                continue
            chain[place]["result"] = result
            timeout = min(5, deadline - time.monotonic())
            if crashed(result) or result["code"] is None:
                failed = True
            elif place + 1 < len(chain) and timeout >= 0.5:
                each[1:] = [place + 1, start(chain[place + 1], timeout)]
                continue
            active.remove(each)


session("what-you-will-build", [])
session("read-commands", ["help", "", pick(["fly", "hello", "remember"]) + " away", "exit", "help"])
first = pick(["send email", "resize photo", "make report"])
second = pick(["backup files", "ping site", "clean cache"])
session("add-a-job", ["status", f"add {first}", f"add {second}", "add", "status"])
session("work-a-job", [f"add {first}", f"add {second}", "work", "work " + pick(["w2", "w3", "w7"]), "work", "status"])
third = pick(["call home", "print bill", "sync notes"])
thing = pick(["upload", "invoice", "export"])
session("a-job-that-fails", [f"add broken {thing}", f"add {third}", "work", "work", "work", "status"])
session("a-job-that-fails", [f"add flaky {thing}", "work", "work", "work"])
session("a-dead-letter-list", ["dead", f"add broken {thing}", f"add {third}", "work", "work", "work", "work", "dead"])
later = pick([10, 20, 45])
session("a-clock-and-later-jobs", [f"later {later} {first}", f"add {second}", "work", "status", f"tick {later}", "work", "status", "tick " + pick(["0", "soon", "-5"])])
session("wait-before-a-retry", [f"add flaky {thing}", "work", "work", "tick 10", "work", "tick 10", "work"])
before = ["mail ada", "mail bob"][: pick([0, 1, 2])]
session("back-off-with-jitter", [f"add {job}" for job in before] + [f"add flaky {thing}", f"add broken {third}"] + ["work"] * (len(before) + 2) + ["tick 40", "work", "work"])
worker = pick(["w2", "w4", "w8"])
session("a-worker-dies", [f"add {first}", f"add {second}", f"crash {worker}", "work", "status", "tick 60", "work"])
early = pick([20, 25])
session("a-visibility-timeout", [f"add {first}", f"crash {worker}", f"tick {early}", "status", f"tick {30 - early}", "crash", "tick 30", "crash", "tick 30"])
session("idempotent-work", [f"add {second}", f"crash {worker}", "tick 30", "work", f"add broken {thing}", "crash", "tick 30", "work"])
session("no-duplicate-jobs", [f"add {first}", f"add {first}", f"add {second}", "work", f"add {first}", "status"])
session("urgent-jobs", [f"add {first}", f"add {second}", f"urgent {third}", "status", "work", "work", "work", "urgent"])
kind = pick(["mail", "text", "call"])
session("a-full-queue", [f"add {kind} {i}" for i in range(1, 7)] + ["work", f"add {kind} 6"])
session("write-it-down", [f"add {first}", "work", f"later {later} {second}", "tick 10"], "kept.log")
runs.append({"about": "write-it-down", "read": os.path.join(folder, "kept.log")})
session("read-it-back", [f"add {first}", f"add {second}", f"crash {worker}", "tick 10"], "again.log")
session("read-it-back", ["status", "tick 20", "work", "work"], "again.log")
session("two-workers-race", [f"add {first}", f"add {second}", "race", "status"])
session("take-a-job-atomically", [f"add {first}", f"add {second}", "race", f"add {third}", "race"])
period = pick([20, 30, 60])
task = pick(["backup", "report", "cleanup"])
session("every-few-seconds", [f"every {period} {task}", f"tick {period}", "work", f"tick {period * 3}", "every " + pick(["0", "often", "-1"]) + f" {task}"])
session("skip-missed-runs", [f"every {period} {task}", "tick " + str(period * pick([3, 4, 5]) + 5), "schedules", f"tick {period}", "status"])
session("no-overlap", [f"every {period} {task}", f"tick {period}", f"tick {period}", "work", f"tick {period}", "status"])
session("stop-a-schedule", [f"every {period} {task}", f"every {period * 2} {first}", "stop s1", "stop s1", "stop " + pick(["s9", "x", "s0"]), f"tick {period * 2}", "schedules"])
session("schedules-in-the-log", [f"every {period} {task}", f"every {period * 2} {first}", "stop s2", f"tick {period}"], "plan.log")
session("schedules-in-the-log", ["schedules", "work", f"tick {period}"], "plan.log")
run_all()

# What each run printed, in order. A run that crashed or did not stop ends the print there.
for run in runs:
    about = run["about"]
    if "read" in run:
        if os.path.exists(run["read"]):
            with open(run["read"], encoding="utf-8") as log:
                for line in log.read().split("\n"):
                    if line:
                        said.append((about, f"jobs.log: {line}"))
        continue
    result = run.get("result")
    if not result:
        said.append(("always", "the check ran out of time: jobs took too long to answer"))
        break
    said.append((about, "sent: " + (" | ".join(run["commands"]) or "nothing")))
    # What jobs printed but its greeting, 13 lines at most: a jobs that prints without end must not flood the check.
    printed = [line for line in result["stdout"].split("\n") if line.strip() and line != "jobs: ready. Type help for the commands."]
    for line in printed[:13]:
        said.append((about, line.rstrip()))
    if len(printed) > 13:
        said.append((about, f"and {len(printed) - 13} more lines"))
    # A crash's line, with each path in it cut to its file's name.
    crash = [line for line in result["stderr"].splitlines() if line[:1].isalpha() and "Error" in line.split(":")[0]]
    if crash:
        said.append(("always", "jobs crashed: " + cut(crash[-1].strip())))
    if result["code"] is None:
        said.append(("always", "jobs did not stop when its input ended, so the check stopped there"))
    elif result["code"] != 0:
        said.append(("always", f"jobs stopped with code {result['code']}"))
    if crash or result["code"] is None:
        break
shutil.rmtree(folder, ignore_errors=True)

# What this step adds is printed whole. Every other line goes into one line with a fingerprint (a hash), so the
# print stays short. With --all, every line is printed, after a first line that says this print is only to look at.
every = sys.argv[3:4] == ["--all"]
shown = [text for about, text in said if every or about in ("always", step)]
other = [text for about, text in said if not (every or about in ("always", step))]
if every:
    print("all lines, printed with --all: never send this print, send the one without --all")
for text in shown:
    print(text)
if other:
    digest = hashlib.sha256("\n".join(other).encode()).hexdigest()[:8]
    print(f"{len(other)} more lines (earlier steps' answers and the logs), fingerprint {digest}: to see them, add --all at the end of the check command")
