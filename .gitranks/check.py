# The quiet check of a step: it starts tok, sends it commands made from the seed and prints what it answered to
# each one. tok reads no clock and no random number, so every run answers the same. It decides nothing: GitRanks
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


# A line with each path in it cut to its file's name: '/home/ada/tok/tok.py' gives 'tok.py'.
def cut(line):
    words = []
    for word in line.split(" "):
        last = max(word.rfind("/"), word.rfind("\\"))
        words.append(word if last < 0 else (word[0] if word[:1] in ("'", '"', "(") else "") + word[last + 1 :])
    return " ".join(words)


# A crash's line starts with the error's name, such as NameError: or TypeError:.
def is_crash(line):
    first = line.split(" ")[0].split(":")[0]
    return first.isalpha() and first.endswith("Error")


# Start tok, send it these lines, and give back what it printed. All the runs together get 20 seconds at most,
# and a tok that does not stop ends the check there.
deadline = time.monotonic() + 20
stopped = False


def start(lines):
    global stopped
    if stopped:
        return None
    timeout = min(10, deadline - time.monotonic())
    if timeout < 0.5:
        stopped = True
        said.append(("always", "the check ran out of time: tok took too long to answer"))
        return None
    sent = "".join(line + "\n" for line in lines).encode()
    env = {**os.environ, "PYTHONIOENCODING": "utf-8"}
    # Files, not pipes: a program tok started and left running can not keep the check waiting.
    with tempfile.TemporaryFile() as out, tempfile.TemporaryFile() as err:
        try:
            code = subprocess.run([sys.executable, "tok.py"], input=sent, stdout=out, stderr=err, timeout=timeout, env=env).returncode
        except subprocess.TimeoutExpired:
            code = None
        out.seek(0)
        err.seek(0)
        stdout, stderr = out.read().decode("utf-8", "replace"), err.read().decode("utf-8", "replace")
    crash = [line for line in stderr.splitlines() if is_crash(line)]
    if crash:
        said.append(("always", "tok crashed: " + cut(crash[-1].strip())))
    if code is None:
        stopped = True
        said.append(("always", "tok did not stop when its input ended, so the check stopped there"))
    elif code != 0:
        said.append(("always", f"tok stopped with code {code}"))
    return [line.rstrip() for line in stdout.split("\n") if line.strip()]


# One run for every step: each command answers one line, shown beside it. Then exit, and a help that must get
# no answer.
# An answer is cut at 300 characters.
def clip(text):
    return text[:300] + "..." if len(text) > 300 else text


def session(groups):
    sent = [line for _, lines in groups for line in lines]
    printed = start(sent + ["exit", "help"])
    if printed is None:
        return
    answers = [line for line in printed if line != "tok: ready. Type help for the commands."]
    i = 0
    for about, lines in groups:
        for line in lines:
            said.append((about, f"{line} -> " + clip(answers[i] if i < len(answers) else "(no answer)")))
            i += 1
    if len(answers) > len(sent):
        said.append(("always", f"tok printed {len(answers) - len(sent)} lines more than the commands it was sent: each answer is one line"))


w = pick(["hello", "banana", "rattle"])
u = pick(["héllo", "naïve", "café"])
e = pick(["hi 😀", "ok 👍", "go 🚀"])
m = pick([20, 30, 40])
main = [("read-commands", [pick(["fly", "split", "count"]) + " away"])]
main.append(("text-to-bytes", [f"encode {w}", f"encode {u}", f"encode {e}", "encode"]))
main.append(("bytes-back-to-text", ["decode " + " ".join(map(str, u.encode())), "decode " + " ".join(map(str, e.encode()[:-1])), "decode 72 300", f"decode {w}"]))
main.append(("count-the-pairs", [f"pairs {w} {w}", "pairs " + pick(["abab", "xyxyx", "lala"]), "pairs a"]))
main.append(("break-ties-by-a-rule", ["pairs " + pick(["dcba", "zyxw", "onml"]), "pairs " + pick(["the cat", "a rat", "big ox"]), "pairs baba"]))
main.append(("merge-the-top-pair", [f"merge {w} {w}", "merge " + pick(["aaaa", "abab", "lalala"]), "merge abc"]))
main.append(("learn-many-merges", ["train text.txt 1000", "train text.txt 0", "train text.txt 1001", "train " + pick(["notes", "story", "book"]) + ".txt 5", f"train text.txt {m}"]))
main.append(("list-the-vocabulary", ["vocab"]))
said3 = pick(["the cat sat on the mat", "the rat ran to the hat", "the boat was red"])
main.append(("encode-with-the-merges", [f"encode {said3}", "encode " + pick(["zebra", "jumps", "quiz"]), "decode 256 257 258"]))
main.append(("the-round-trip", [f"roundtrip {u}", f"roundtrip the {e}", "roundtrip"]))
file = ".gitranks/check.merges"
main.append(("save-and-load", [f"save {file}", "load text.txt", "load " + pick(["old", "mine", "saved"]) + ".merges", "save"]))
main.append(("split-into-words", [f"train text.txt {m}", f"encode {said3}", "pairs a cat"]))
main.append(("special-tokens", [f"encode {w}<|end|>{w}", f"train text.txt {m}", "vocab", f"decode {256 + m}"]))
main.append(("count-the-tokens", [f"count {said3}", f"count {u}", "count <|end|>", "count"]))
main.append(("smaller-vocabularies", ["train text.txt 50", f"compare {said3}", "compare " + pick(["zebra", "jumps", "quiz"])]))
foreign = pick(["привіт світ", "γεια σου κόσμε", "こんにちは"])
main.append(("numbers-and-other-languages", ["count the cat " + pick(["12345", "2026", "3.14159"]) + f" {foreign}", "count strawberry", "count a <|end|> 42"]))
main.append(("count-the-work", [f"train text.txt {m}", "train text.txt 1000"]))
main.append(("update-only-what-changed", [f"train text.txt {m}", "train text.txt 1000"]))
main.append(("race-the-two", [f"race text.txt {m}", "race text.txt 0"]))
main.append(("keep-a-heap", ["heap " + pick(["5 1 4", "3 9 2 7", "8 1 8"]), "heap 2 x"]))
main.append(("pick-from-the-heap", [f"race text.txt {m}", "race text.txt 1000"]))
main.append(("encode-by-rank", [f"race text.txt {m}", "race text.txt 1000", f"encode {said3}"]))
session(main)
# A new tok reads back the merges the first one saved, and encodes the same text.
session([("save-and-load", [f"load {file}", f"encode {said3}"])])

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
