# The quiet check of a step: it starts server a few times, each time with commands made from the seed, and prints
# what server answered. It decides nothing: GitRanks compares the print with what it expects. server has no real
# clock and no real model, so every run goes the same way.
import hashlib
import os
import re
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
ENV = {**os.environ, "PYTHONIOENCODING": "utf-8"}


def cut(line):
    line = re.sub(r"""(['"])[^'"]*[\\/]([^\\/'"]*)\1""", r"\1\2\1", line)
    return re.sub(r"(?:[A-Za-z]:)?[\\/]\S*[\\/]([^\\/\s]+)", r"\1", line)


runs = []  # each run of server, in order


# A run of server with these commands sent to it. The runs may go side by side; what each printed is read in order
# at the end.
def session(about, commands):
    runs.append({"about": about, "commands": commands})


# Start server once and send it the commands. Files, not pipes: a program server started and left running can not
# keep the check waiting.
def start(run, timeout):
    out, err = tempfile.TemporaryFile(), tempfile.TemporaryFile()
    proc = subprocess.Popen([sys.executable, "server.py"], stdin=subprocess.PIPE, stdout=out, stderr=err, env=ENV)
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


# Every run, 4 at a time at most. All of them together get 25 seconds, and each run 5 seconds: a server that
# crashes or does not stop starts no new run, since the next runs would fail the same way.
def run_all():
    deadline = time.monotonic() + 25
    waiting = list(runs)
    lanes = max(2, min(4, os.cpu_count() or 2))
    active = []  # each: the run and the started run
    failed = False
    while waiting or active:
        while waiting and not failed and len(active) < lanes:
            timeout = min(5, deadline - time.monotonic())
            if timeout < 0.5:
                break
            run = waiting.pop(0)
            active.append((run, start(run, timeout)))
        if not active:
            break
        time.sleep(0.005)
        for each in list(active):
            result = ended(each[1])
            if result is None:
                continue
            each[0]["result"] = result
            failed = failed or crashed(result) or result["code"] is None
            active.remove(each)


session("what-you-will-build", [])
session("read-commands", ["help", "", pick(["fly", "hello", "batch"]) + " now", "exit", "help"])
ana, bob, cy, dan = pick([["ana", "bob", "cy", "dan"], ["eve", "fay", "gus", "hal"], ["ivy", "jon", "kim", "lee"]])
session("a-queue-of-requests", [f"send {ana} " + str(pick([3, 4, 7])), f"send {bob} 1", "send", f"send {cy} " + pick(["0", "51", "two"]), f"send {cy} 2 more", f"send {dan} 50"])
gap = pick([20, 30, 45])
session("a-clock-of-its-own", ["status", f"send {ana} 3", f"tick {gap}", f"send {bob} 2", "tick 25", "status", "tick " + pick(["0", "60001"]), "tick soon"])
long = pick([2, 3, 4])
session("a-slow-model", [f"send {ana} {long}", f"send {bob} 2", f"tick {long * 50 - 10}", "status", "tick 200"])
session("stream-the-tokens", [f"send {ana} {long}", f"send {bob} 1", f"tick {long * 50 - 30}", "status", "tick 80"])
per = pick([400, 80])
session("count-tokens-a-second", ["report", f"send {ana} {long}", f"send {bob} 1", f"tick {(long + 1) * per}", "report"])
session("measure-the-waits", [f"send {ana} 1", f"tick {gap}", f"send {bob} 3", "tick 300", "report"])
session("a-batch-by-size", [f"send {ana} 2", f"send {bob} 1", f"send {cy} {long}", "tick 300", f"send {dan} 1", f"send {ana} 2", "tick 400"])
four = [f"send {caller} 1" for caller in [cy, dan, ana, bob]]
session("a-deadline-to-start", [f"send {ana} 1", f"tick {gap}", f"send {bob} 1", "tick " + str(pick([200, 300]))] + four + ["tick 100"])
session("replies-of-different-lengths", [f"send {ana} 3", f"send {bob} " + str(pick([1, 2])), "tick 400", "report"])
session("join-and-leave-at-each-step", [f"send {ana} {long}", f"send {bob} 1", f"send {cy} 1", f"send {dan} 1", f"send {cy} 2", "tick 400"])
big = pick([20, 25, 30])
session("refuse-when-the-queue-is-full", [f"send {ana} {big}", f"send {bob} {35 - big}", f"send {cy} 6", f"send {cy} 5", f"send {dan} 1", "tick 100", f"send {dan} 30", "status"])
at = pick([130, 170])
session("a-caller-who-leaves", [f"send {ana} 3", f"send {bob} 2", f"tick {at}", f"send {cy} 1", "cancel r3", "cancel r2", f"tick {230 - at}", "report"])
longest = pick([5, 6])
session("callers-who-give-up", [f"send {ana} 4", f"send {bob} 4", f"send {cy} 4", f"send {dan} {longest}", "tick 20", f"send {ana} 1", "tick 300"])
session("a-model-step-fails", [f"send {ana} " + str(pick([3, 4])), "tick 140", f"send {bob} 1", "tick 10", f"send {cy} 1", "fail", "tick 200"])
session("a-fair-share-for-each-caller", [f"send {bob} 1", f"send {cy} 3", f"send {cy} 3", f"send {cy} 1", f"send {bob} 1", f"send {bob} 1", "tick 400"])
session("choose-a-batch-size", ["compare", "compare " + str(pick([0, 50, 100, 300])), "compare " + pick(["1001", "-1"]), "compare fast"])
run_all()

# What each run printed, in order. A run that crashed or did not stop ends the print there.
for run in runs:
    about = run["about"]
    result = run.get("result")
    if not result:
        said.append(("always", "the check ran out of time: server took too long to answer"))
        break
    said.append((about, "sent: " + (" | ".join(run["commands"]) or "nothing")))
    # What server printed but its greeting, 13 lines at most: a server that prints without end must not flood the check.
    printed = [line for line in result["stdout"].split("\n") if line.strip() and line != "server: ready. Type help for the commands."]
    for line in printed[:13]:
        said.append((about, line.rstrip()))
    if len(printed) > 13:
        said.append((about, f"and {len(printed) - 13} more lines"))
    # A crash's line, with each path in it cut to its file's name.
    crash = [line for line in result["stderr"].splitlines() if line[:1].isalpha() and "Error" in line.split(":")[0]]
    if crash:
        said.append(("always", "server crashed: " + cut(crash[-1].strip())))
    if result["code"] is None:
        said.append(("always", "server did not stop when its input ended, so the check stopped there"))
    elif result["code"] != 0:
        said.append(("always", f"server stopped with code {result['code']}"))
    if crash or result["code"] is None:
        break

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
    print(f"{len(other)} more lines (earlier steps' answers), fingerprint {digest}: to see them, add --all at the end of the check command")
