# The quiet check: it runs the limiter on commands made from the seed and prints each answer. GitRanks compares.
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
READY = "limiter: ready. Type help for the commands."


def cut(line):
    line = re.sub(r"""(['"])[^'"]*[\\/]([^\\/'"]*)\1""", r"\1\2\1", line)
    return re.sub(r"(?:[A-Za-z]:)?[\\/]\S*[\\/]([^\\/\s]+)", r"\1", line)


# Run the limiter once on these lines. All runs share 20 seconds, and a limiter that hangs ends the check.
deadline = time.monotonic() + 20
stopped = False


def start(lines):
    global stopped
    if stopped:
        return None
    timeout = min(10, deadline - time.monotonic())
    if timeout < 0.5:
        stopped = True
        said.append(("always", "the check ran out of time: the limiter took too long to answer"))
        return None
    sent = "".join(line + "\n" for line in lines).encode()
    env = {**os.environ, "PYTHONIOENCODING": "utf-8"}
    # Files, not pipes: a program the limiter started and left running can not keep the check waiting.
    with tempfile.TemporaryFile() as out, tempfile.TemporaryFile() as err:
        try:
            code = subprocess.run([sys.executable, "limiter.py"], input=sent, stdout=out, stderr=err, timeout=timeout, env=env).returncode
        except subprocess.TimeoutExpired:
            code = None
        out.seek(0)
        err.seek(0)
        stdout, stderr = out.read().decode("utf-8", "replace"), err.read().decode("utf-8", "replace")
    # A crash's line, with each path in it cut to its file's name.
    crash = [line for line in stderr.splitlines() if line[:1].isalpha() and "Error" in line.split(":")[0]]
    if crash:
        said.append(("always", "the limiter crashed: " + cut(crash[-1].strip())))
    if code is None:
        stopped = True
        said.append(("always", "the limiter did not stop when its input ended, so the check stopped there"))
    elif code != 0:
        said.append(("always", f"the limiter stopped with code {code}"))
    return [line.rstrip() for line in stdout.splitlines() if line.strip()]


# A run whose every printed line is shown as it is, after the lines it was sent.
def alone(about, lines):
    printed = start(lines)
    if printed is None:
        return
    said.append((about, "sent: " + (" | ".join(lines) or "nothing")))
    for line in printed[:12]:
        said.append((about, line))


# The other steps share one run, each command beside its one-line answer. A loop shows its first command's answers,
# as their first words with how many in a row.
groups = []


def secs(ms):
    return str(ms // 1000) if ms % 1000 == 0 else str(ms / 1000)


alone("what-you-will-build", [])
alone("read-commands", ["help", "", pick(["fly", "hello", "throttle"]) + " away", "exit", "help"])
first = pick([2500, 1250, 750])
second = pick([3000, 10000, 1])
groups.append(("a-fake-clock", ["time", f"wait {secs(first)}", f"wait {secs(second)}", "time", "wait " + pick(["-1", "soon", "2.5555", "1,5"]), "wait"]))
clock = first + second
k1, k2 = pick([["alice", "bob"], ["ana", "ben"], ["ivy", "kai"]])
into = pick([0, 2500, 6000])
groups.append(("count-in-a-window", [f"wait {secs(10000 - clock % 10000 + into)}", f"hit {k1}", f"hit {k1}", f"hit {k1}", f"hit {k2}", f"hit {k2}", f"hit {k2}", f"wait {secs(10000 - into)}", f"hit {k2}", "hit"]))
k3, k4 = pick([["carol", "dan"], ["cy", "dee"], ["max", "mia"]])
groups.append(("a-window-for-each-key", ["reset", f"hit {k3}", f"hit {k3}", f"hit {k3}", f"hit {k4}", f"hit {k3}", f"hit {k3}", f"hit {k3}", "reset", f"hit {k3}"]))
k5 = pick(["erin", "eli", "zoe"])
late = pick(["9", "9.5", "9.9"])
soon = pick(["0.2", "0.5", "1"])
groups.append(("hit-many-at-once", ["reset", f"wait {late}", f"hits {k5} 5", f"wait {soon}", f"hits {k5} 5", f"hits {k5} 3", f"hits {k5} " + pick(["0", "lots", "1001"]), f"hits {k5}"]))
k6 = pick(["fay", "finn", "gus"])
groups.append(("a-sliding-log", ["reset", "use log", "use " + pick(["tree", "slow", "LOG"]), f"wait {late}", f"hits {k6} 5", f"wait {soon}", f"hits {k6} 5", f"hit {k6}"]))
k7 = pick(["hal", "hope", "ida"])
loop = {"loop": [f"hit {k7}", "wait " + pick(["1", "1.5"])], "times": 12}
groups.append(("denied-spends-nothing", ["reset", "use log", loop, f"hit {k7}", "use fixed", f"hits {k7}2 7", f"hit {k7}2"]))
k8 = pick(["jay", "jo", "kim"])
at = pick([1500, 3000, 7250])
groups.append(("when-to-try-again", ["reset", "use fixed", f"wait {secs(at)}", f"hits {k8} 5", f"hit {k8}", f"wait {secs(10000 - at)}", f"hit {k8}"]))
groups.append(("when-to-try-again", ["use log", f"hit {k8}2", "wait 2", f"hits {k8}2 4", f"hit {k8}2", "wait " + pick(["7.999", "8"]), f"hit {k8}2"]))
k9 = pick(["lee", "liv", "mo"])
half = pick([5000, 7500, 9000])
groups.append(("a-sliding-counter", ["reset", "use sliding", f"wait {secs(half)}", f"hits {k9} 4", f"wait {secs(12000 - half)}", f"hit {k9}", f"hits {k9} 2", f"hit {k9}", "wait " + pick(["3", "6.5", "9"]), f"hit {k9}"]))
groups.append(("a-sliding-counter", [f"hits {k9}2 5", f"hit {k9}2", "wait " + pick(["25", "30", "41"]), f"hit {k9}2"]))
k10 = pick(["ned", "nia", "oz"])
groups.append(("a-token-bucket", ["reset", "use bucket", f"hits {k10} 5", f"hit {k10}", "wait " + pick(["0.5", "1", "1.5"]), f"hit {k10}", "wait 2", f"hit {k10}", "wait 60", f"hit {k10}", f"hits {k10} 6"]))
k11 = pick(["pat", "pia", "quin"])
groups.append(("a-leaky-bucket", ["reset", "use leaky", f"hits {k11} 3", f"hit {k11}", f"hit {k11}", f"hit {k11}", "wait " + pick(["1", "2", "3.5"]), f"hit {k11}", "wait 20", f"hit {k11}"]))
k12, k13 = pick([["ray", "rex"], ["sam", "sky"], ["tom", "tia"]])
groups.append(("a-limit-for-each-plan", ["reset", "use fixed", f"plan {k12} pro", f"hits {k12} 25", f"hits {k13} 7", f"plan {k12} " + pick(["gold", "PRO", "free!"]), f"plan {k12}", "use bucket", "wait 10", f"hits {k12} 22", f"plan {k12} free", f"hit {k12}"]))
k14 = pick(["uma", "val", "wes"])
groups.append(("forget-idle-keys", ["reset", "use fixed", f"hits {k14} 2", "use log", f"hits {k14}2 2", "use bucket", f"hit {k14}3", "keys", "wait " + pick(["2", "5", "9.999"]), "keys", "wait 10", "keys"]))
k15 = pick(["xia", "yan", "zed"])
groups.append(("weigh-each-request", ["reset", "use fixed", f"hit {k15} 3", f"hit {k15} 3", f"hit {k15} 2", f"hit {k15} " + pick(["6", "9", "50"]), f"hit {k15} " + pick(["0", "x", "2.5"]), "use log", f"hit {k15}2 4", f"hit {k15}2 2", "use bucket", f"hit {k15}3 5"]))
groups.append(("compare-the-algorithms", ["reset", "wait 3", "compare", "compare " + pick(["5@9 3@14 5@19.5", "10@0 10@5", "3@2.5 3@12.5"]), "compare " + pick(["5@2 5@1", "x", "10@-1"]), "keys", "time"]))
s1 = pick(["sara", "seth", "sol"])
groups.append(("two-servers", ["reset", f"on a hits {s1} 5", f"on b hits {s1} 5", f"on a hit {s1}", f"on b hit {s1}", f"hits {s1} 5", "on " + pick(["c", "A", "ab"]) + f" hit {s1}", "on a " + pick(["use log", "wait 1", "keys"])]))
s2 = pick(["tara", "ted", "tess"])
groups.append(("one-shared-store", ["reset", "store", f"on a hits {s2} 3", f"on b hits {s2} 3", "store", f"on b hit {s2}2", "store", f"on a hit {s2}2"]))
s3 = pick(["una", "uri", "ula"])
ahead = pick(["3", "4"])
groups.append(("one-atomic-step", ["reset", f"on a hits {s3} {ahead}", f"race {s3}", f"race {s3}", f"on a hit {s3}", f"race {s3}2", f"race {s3}2"]))
s4 = pick(["vic", "vera", "vin"])
most = pick([5000, 9999])
groups.append(("counts-that-expire", ["reset", f"on a hits {s4} 2", f"on b hit {s4}2", "store", f"wait {secs(most)}", "store", f"wait {secs(10000 - most)}", "store", f"on a hit {s4}"]))
s5 = pick(["wren", "will", "wynn"])
groups.append(("the-store-is-down", ["reset", f"on a hit {s5}", "store down", "store", f"on a hit {s5}", "fail closed", f"on b hits {s5} 2", f"race {s5}", "fail " + pick(["shut", "maybe", "OPEN"]), "store up", f"on a hit {s5}", "store " + pick(["sideways", "off"]), "fail open"]))

# One run for every group, then each command beside its answer.
sent = [line for _, items in groups for item in items for line in ([item] if isinstance(item, str) else item["loop"] * item["times"])]
printed = start(sent)
if printed is not None:
    answers = iter([line for line in printed if line != READY])
    extra = len([line for line in printed if line != READY]) - len(sent)
    for about, items in groups:
        for item in items:
            if isinstance(item, str):
                said.append((about, f"{item} -> {next(answers, '(no answer)')}"))
                continue
            runs = []
            for _ in range(item["times"]):
                for j, answer in enumerate([next(answers, "(no answer)") for _ in item["loop"]]):
                    word = answer.split(",")[0]
                    if j > 0:
                        continue
                    if runs and runs[-1][0] == word:
                        runs[-1][1] += 1
                    else:
                        runs.append([word, 1])
            said.append((about, ", then ".join(item["loop"]) + f", {item['times']} times -> " + ", ".join(f"{word} x{count}" for word, count in runs)))
    if extra > 0:
        said.append(("always", f"the limiter printed {extra} lines more than the commands it was sent: each answer is one line"))

# This step's lines in full; the rest folded into one line with a fingerprint. --all prints every line.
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
