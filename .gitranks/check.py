# The quiet check of a step: it starts rx, sends it commands made from the seed and prints what it answered to
# each one. rx reads no clock and no random number, so every run answers the same. It decides nothing: GitRanks
# compares the print with what it expects.
import hashlib
import os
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


# A line with each path in it cut to its file's name: '/home/ada/rx/rx.py' gives 'rx.py'. No re, as in rx.
def cut(line):
    words = []
    for word in line.split(" "):
        last = max(word.rfind("/"), word.rfind("\\"))
        words.append(word if last < 0 else (word[0] if word[:1] in ("'", '"', "(") else "") + word[last + 1 :])
    return " ".join(words)


# A crash's line starts with the error's name, such as RecursionError: or NameError:.
def is_crash(line):
    first = line.split(" ")[0].split(":")[0]
    return first.isalpha() and first.endswith("Error")


# Start rx once, send it these lines, and give back what it printed. All the runs together get 20 seconds at most,
# and an rx that does not stop ends the check there.
deadline = time.monotonic() + 20
stopped = False


def start(lines):
    global stopped
    if stopped:
        return None
    timeout = min(10, deadline - time.monotonic())
    if timeout < 0.5:
        stopped = True
        said.append(("always", "the check ran out of time: rx took too long to answer"))
        return None
    sent = "".join(line + "\n" for line in lines).encode()
    env = {**os.environ, "PYTHONIOENCODING": "utf-8"}
    # Files, not pipes: a program rx started and left running can not keep the check waiting.
    with tempfile.TemporaryFile() as out, tempfile.TemporaryFile() as err:
        try:
            code = subprocess.run([sys.executable, "rx.py"], input=sent, stdout=out, stderr=err, timeout=timeout, env=env).returncode
        except subprocess.TimeoutExpired:
            code = None
        out.seek(0)
        err.seek(0)
        stdout, stderr = out.read().decode("utf-8", "replace"), err.read().decode("utf-8", "replace")
    # A crash's line, with each path in it cut to its file's name.
    crash = [line for line in stderr.splitlines() if is_crash(line)]
    if crash:
        said.append(("always", "rx crashed: " + cut(crash[-1].strip())))
    if code is None:
        stopped = True
        said.append(("always", "rx did not stop when its input ended, so the check stopped there"))
    elif code != 0:
        said.append(("always", f"rx stopped with code {code}"))
    return [line.rstrip() for line in stdout.splitlines() if line.strip()]


# A run whose every printed line is shown as it is, after the lines it was sent.
def alone(about, lines):
    printed = start(lines)
    if printed is None:
        return
    said.append((about, "sent: " + (" | ".join(lines) or "nothing")))
    for line in printed[:12]:
        said.append((about, line))


# The other steps share one run: each command answers one line, shown beside it. A long command is shown cut short.
groups = []


def short(line):
    return f"{line[:30]}... ({len(line)} characters)" if len(line) > 60 else line


alone("what-you-will-build", [])
alone("read-commands", ["help", "", pick(["fly", "grep", "parse"]) + " away", "exit", "help"])
w = pick(["cat", "sun", "map"])
groups.append(("match-a-literal", [f"match {w} {w}s and more", f"match {w} the {w}", f"match {w}s {w}", "match"]))
groups.append(("read-the-pattern", [f"tree {w}", "tree " + pick(["x", "7", "Q"]), "tree", "tree " + pick(["a b", "ab cd"])]))
x, y = pick([["a", "b"], ["n", "o"], ["s", "t"]])
groups.append(("match-any-character", [f"match {x}.{y} {x}{y}{y}", f"match {x}.{y} {x}😀{y}", f"match ... {x}{y}", f"tree {x}.{y}"]))
a, b = pick([["a", "b"], ["x", "y"], ["o", "k"]])
groups.append(("zero-or-more", [f"match {a}*{b} {a}{a}{a}{b}", f"match {a}*{b} {b}", f"match {a}*{b} {a}{a}", f"match .*{b} {a}{b}{a}{b}{a}", f"tree {a}{b}*"]))
groups.append(("one-or-more-and-maybe", [f"match {a}+{b} {b}", f"match {a}+{b} {a}{a}{b}", "match colou?r " + pick(["color", "colour"]), f"tree {a}+{b}?", "tree " + pick(["*", "+", "?"]) + a, f"tree {a}**"]))
groups.append(("find-anywhere", ["find o+ " + pick(["foo bar", "a book", "hello moon"]), "match o+ " + pick(["foo", "too"]), f"find {w} con{w}", f"find z+ {w}", f"find {a}* {b}{b}"]))
groups.append(("anchor-the-ends", [f"find ^{b} {a}{b}", f"find ^{a} {a}{b}", f"find {b}$ {a}{b}{b}", f"find {a}$ {a}{b}", f"tree ^{a}.*$"]))
groups.append(("count-the-steps", [f"steps {w} {w}", f"steps {w} the {w}", f"steps {a}*{b} {a * pick([3, 5, 8])}{b}", f"steps z {w}"]))
g = pick(["ab", "no", "la"])
groups.append(("group-with-parentheses", [f"tree ({g})+", f"find ({g})+ x{g}{g}{g[0]}", f"match ({a}.)*c {a}1{a}2c", f"tree ({g}", f"tree {g})", f"find ({a}*)* {b}"]))
p, q = pick([["cat", "dog"], ["red", "blue"], ["tea", "milk"]])
groups.append(("one-or-the-other", [f"tree {p}|{q}", f"find {p}|{q} hot{q}", "find gr(a|e)y " + pick(["grey", "gray"]), f"tree {a}|{b}*c", f"find ({a}|{a}{b})c {a}{b}c"]))
groups.append(("a-class-of-characters", ["find [aeiou]+ " + pick(["queue", "rhythm and blues", "beautiful"]), "find [^aeiou]+ " + pick(["strengths", "ouch", "aerial"]), f"tree [{p}]", f"tree [^{a}{b}]x", f"tree [{a}{b}"]))
groups.append(("ranges-in-a-class", [f"find [0-9]+ {w}" + pick(["123", "2026", "7"]), "find [a-c]+ xx" + pick(["abc", "cab", "bad"]), "tree [a-cx-z]", "tree [" + pick(["z-a", "9-0", "b-a"]) + "]", "find [-a]+ x-a-"]))
groups.append(("escapes-and-shorthands", ["find \\d+ room " + pick(["42", "7", "101"]), "find \\w+ ...hi_5!", "find a\\sb a b", "find 1\\.5 1x5 1.5", "tree [\\d.]", "tree \\" + pick(["q", "k", "z"]), "tree a\\"]))
groups.append(("capture-groups", ["groups (\\d+)-(\\d+) call " + pick(["555-0199", "12-34", "7-8"]) + " now", f"groups ({a})|({b}) {b}", f"groups ({a}+)({b}*) {a}{a}", "groups x(y)? x", f"groups ({a}){b}|{a}c {a}c", f"groups (({a})|{b})+ {a}{b}"]))
groups.append(("counted-repeats", [f"find {a}{{2,3}} {a * pick([1, 4, 5])}", "find \\d{3} 12 345", f"tree {a}{{2,}}", f"tree {a}{{" + pick(["3,1", ",2", "2"]), f"find ({g}){{2}} {g}{g}{g}", f"tree {a}{{101}}"]))
groups.append(("lazy-repeats", ["find <.*> <a><b>", "find <.*?> <a><b>", f"tree {a}+?", f"find {a}{{2,4}}? {a}{a}{a}{a}", f"find {a}??{b} {a}{b}"]))
many = pick([8, 9, 10])
groups.append(("a-limit-on-steps", [f"steps (a+)+b {'a' * count}" for count in (many, many + 2, many + 4, 30)]))
groups.append(("a-limit-on-steps", [f"steps a+b {'a' * 30}", "find a*b " + "a" * pick([100, 110]), "find a* " + "a" * 130, f"find a*b {'a' * 20000}"]))
groups.append(("compile-to-a-program", [f"program {w}", "program ^a.$", f"program ({a})({b})", f"program [{a}{b}]\\d"]))
groups.append(("split-into-two-ways", [f"program {a}|{b}", f"program {p}|{q}|x", f"program ({a}|{b})c"]))
groups.append(("loop-back", [f"program {a}*", f"program {a}+{b}", f"program {a}?", f"program {a}{{2,3}}", f"program {a}*?", "program (a{100}){100}"]))
groups.append(("follow-every-way", [f"ways {a}*{b}|c", f"ways ^{a}|{b}", f"ways ({a}|{b})*c", f"ways {a}?{b}?", f"ways ({a}*)*"]))
race = [f"race {a}+ {a}{a}{a}", f"race {a}.*c|{b} {a}{b}c", "race (a+)+b " + "a" * pick([20, 25, 30]), f"race x+ {w}xx"]
groups.append(("race-the-two-engines", [*race, f"race \\d+ {w}" + pick(["123", "2026"]), "race a*b " + "a" * pick([300, 500]), f"race <.*?> <{a}><{b}>"]))

# Send every group's commands in one run, then match each command with the line it was answered with.
sent = [line for _, lines in groups for line in lines]
printed = start(sent)
if printed is not None:
    answers = [line for line in printed if line != "rx: ready. Type help for the commands."]
    i = 0
    for about, lines in groups:
        for line in lines:
            said.append((about, f"{short(line)} -> " + (answers[i] if i < len(answers) else "(no answer)")))
            i += 1
    if len(answers) > len(sent):
        said.append(("always", f"rx printed {len(answers) - len(sent)} lines more than the commands it was sent: each answer is one line"))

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
