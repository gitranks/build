# The quiet check of a step: it sends vm commands made from the seed and prints its answers. It decides
# nothing: GitRanks compares the print with what it expects.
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

# A line with each path in it cut to its file's name: '/home/ada/vm/vm.py' gives 'vm.py'.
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

# Start vm, send it these lines, and give back what it printed. All runs together get 20 seconds at most.
deadline = time.monotonic() + 20
stopped = False

def start(lines):
    global stopped
    if stopped:
        return None
    timeout = min(15, deadline - time.monotonic())
    if timeout < 0.5:
        stopped = True
        said.append(("always", "the check ran out of time: vm took too long to answer"))
        return None
    sent = "".join(line + "\n" for line in lines).encode()
    env = {**os.environ, "PYTHONIOENCODING": "utf-8"}
    # Files, not pipes: a program vm started and left running can not keep the check waiting.
    with tempfile.TemporaryFile() as out, tempfile.TemporaryFile() as err:
        try:
            code = subprocess.run([sys.executable, "vm.py"], input=sent, stdout=out, stderr=err, timeout=timeout, env=env).returncode
        except subprocess.TimeoutExpired:
            code = None
        out.seek(0)
        err.seek(0)
        stdout, stderr = out.read().decode("utf-8", "replace"), err.read().decode("utf-8", "replace")
    crash = [line for line in stderr.splitlines() if is_crash(line)]
    if code is None:
        stopped = True
        said.append(("always", "vm did not stop when its input ended, so the check stopped there"))
    elif crash:
        said.append(("always", "vm crashed: " + cut(crash[-1].strip())))
    elif code != 0:
        said.append(("always", f"vm stopped with code {code}"))
    return [line.rstrip() for line in stdout.splitlines() if line.strip()]

# A run whose every printed line is shown as it is, after the lines it was sent.
def alone(about, lines):
    printed = start(lines)
    if printed is None:
        return
    said.append((about, "sent: " + (" | ".join(lines) or "nothing")))
    for line in printed[:10]:
        said.append((about, line))

# The other steps share one run: each command answers one line, shown beside it, a long one cut short.
groups = []

def short(line):
    return f"{line[:80]}... ({len(line)} characters)" if len(line) > 110 else line

alone("what-you-will-build", [])
alone("read-commands", ["help", f"{pick(['fly', 'jump', 'go'])} away", "exit", "help"])
a, b = pick([[12, 30], [7, 5], [40, 2], [9, 13]])
groups.append(("read-instructions", [f"asm push {a}; push {b}; add; print", f"asm {pick(['fly', 'mov', 'jmp'])} 2", f"asm  push   {b} ;; add {a}", "asm"]))
groups.append(("check-the-operands", [f"asm push {a}; push {b}; add; print", "asm push", f"asm add {b}", f"asm push {pick(['x', '1.5', '2 3'])}", "asm push 1234567890123456"]))
groups.append(("push-add-and-print", [f"asm push {a}; push {b}; add; print", f"asm push {a}; print; push -{b}; print", f"asm push {a}; {pick(['add', 'print; print'])}", "asm"]))
x, y = pick([[7, 2], [9, 4], [17, 5], [29, 4]])
groups.append(("compile-a-number", [f"run {a}", f"run 00{b}", f"run {a} {b}", f"run {pick(['x', '+', '('])}", "run"]))
groups.append(("compile-a-sum", [f"run {a} + {b} - 1", f"run {x}-{y}+{a}", f"run {y} - {x} - {a}", f"run {a} +", f"run {a} {pick(['@', '?', '&'])} {b}"]))
groups.append(("precedence-and-brackets", ["run 2 + 3 * 4", f"run ({a} + {b}) * 2", f"run {a} - {x} / {y}", f"run (0 - {x}) / {y}", f"run {a} / ({b} - {b})", "run 999999999 * 999999999 * 99", f"run ({a} + 1", "run " + "(" * 41 + " 1 " + ")" * 41]))
huge = pick([70000, 123456, 1000000])
groups.append(("instructions-as-bytes", [f"bytes {a} + {b}", "bytes 2 + 3 * 4", f"bytes {a} * {a} + {b}", f"bytes {huge}", f"run {huge} + 1"]))
groups.append(("run-the-bytes", [f"dis {a} + {b}", "dis 2 + 3 * 4", f"dis ({a} - 1) * {b}", f"dis {huge} * 2"]))
groups.append(("trace-the-stack", [f"trace {a} + {b} * 2", f"trace {x} / ({y} - {y})", "trace 1 + 2 + 3 + 4 + 5 + 6 + 7 + 8", f"asm push {a}; print; {pick(['add', 'print'])}"]))
v = pick(["x", "count", "total_2"])
groups.append(("variables-in-slots", [f"run {v} = {a}; y = {v} * 2; {v} + y", f"run {v} = {a}; {v} = {v} + {b}; {v}", f"run {pick(['y', 'size', 'Count'])} + 1", f"dis {v} = {a}; {v} + 1", f"asm push {b}; store 3; load 3; load 3; mul; print", "asm load 300"]))
groups.append(("compare-two-numbers", [f"run {a} < {b}; {b} < {a}", f"run {a} == {a}; {a} != {a}", "run 1 + 2 < 2 * 2", f"dis {v} = {a}; {v} >= {b}", "run 3 <= 3; 4 >= 5; 2 > 1"]))
w = pick([0, 1])
groups.append(("jump-in-the-bytecode", [f"asm push {w}; jump_if_false 10; push {a}; print; push {b}; print", f"asm jump 7; push {a}; print; push {b}; print", f"asm push {x}; jump 1", f"asm push {x}; jump 5", "asm jump 0", "asm jump 2"]))
groups.append(("if-and-else", [f"run {v} = {a}; if {v} > {b} {{ 1 }} else {{ 2 }}", f"run if {a} < 0 {{ 1 }} {b}", f"run if {a} > 0 {{ 1 }} {b}", f"dis {v} = {a}; if {v} < {b} {{ 3 }} else {{ 4 }}", "run if 1 { 2"]))
top = pick([3, 4, 5])
groups.append(("while-loops", [f"run i = 0; while i < {top} {{ i = i + 1; i }}", f"run n = {top}; s = 0; while n > 0 {{ s = s + n; n = n - 1 }} s", f"dis i = 0; while i < {top} {{ i = i + 1 }}", "run while 1 { }"]))
groups.append(("call-and-return", [f"asm jump 7; push {a}; ret; call 3; print", f"asm jump 7; push {a}; ret; call 3; call 3; add; print", f"asm ret; push {a}; print", "asm call 0"]))
f = pick(["seven", "answer", "get_it"])
groups.append(("compile-functions", [f"run fn {f}() {{ return {a} }} {f}()", f"run fn {f}() {{ k = {b}; return k * 2 }} {f}() + 1", f"dis fn {f}() {{ return {x} }} {f}()", f"run fn {f}() {{ {a} }} {f}()", f"run return {a}"]))
fib = "fn fib(n) { if n < 2 { return n } return fib(n - 1) + fib(n - 2) }"
groups.append(("arguments-and-recursion", [f"run fn sq(n) {{ return n * n }} sq({a})", f"run {fib} fib({pick([10, 12, 15])})", f"run fn minus(a, b) {{ return a - b }} minus({a}, {b})", f"run fn one(a) {{ return a }} one({a}, {b})", "dis fn sub(a, b) { return a - b } sub(1, 2)", f"run fn deep(n) {{ return 1 + deep(n + 1) }} deep({a})"]))
groups.append(("count-the-instructions", [f"stats {a} + {b} * 2", f"stats i = 0; while i < {top} {{ i = i + 1 }}", f"stats {fib} fib({pick([5, 6, 7])})", "stats fn f() { return 1 }", "stats"]))
loop = f"i = 0; s = 0; while i < {top * 2} {{ if i < {top} {{ s = s + i }} else {{ s = s + 2 * {b} }} i = i + 1 }} s"
down = "fn down(n) { if n == 0 { return 0 } return down(n - 1) }"
groups.append(("count-both-ways", [f"compare {a} + {b} * 2", f"compare {loop}", f"compare {a} / 0", f"compare {down} down({pick([5, 8])})"]))
groups.append(("fold-constants", [f"dis {a} + {b} * 2", f"compare {v} = 60 * 60 * {pick([24, 12])}; {v}", f"dis {a} / 0", f"dis {v} = 1; {v} * (2 + {b})", "bytes 1 + 2"]))
groups.append(("jumps-to-jumps", [f"dis x = {w}; while x {{ if x {{ x = 0 }} }}", f"compare {loop}", f"compare i = 0; while i < {top * 2} {{ i = i + 1; if i == 2 {{ i = i + 1 }} }} i"]))
groups.append(("a-superinstruction", [f"dis {v} = 1; {v} + {a}", f"dis {v} = 1; {a} + {v}", f"compare i = 0; while i < {top} {{ i = i + 1 }} i", f"trace {v} = {b}; {v} + 1", f"run {v} = 9007199254740; {v} * 999 + 999999999999999"]))
groups.append(("tail-calls", [f"run {down} down({pick([150, 200, 500])})", f"compare {down} down({pick([20, 50])})", f"run fn sum(n, s) {{ if n == 0 {{ return s }} return sum(n - 1, s + n) }} sum({pick([300, 400])}, 0)", "dis fn f(n) { return f(n) } 1", f"run fn deep(n) {{ return 1 + deep(n + 1) }} deep({a})", "run fn f(n, s) { if s { t = 7 } if n == 0 { return t } return f(n - 1, 0) } f(1, 1)"]))

# Send every group's commands in one run, then match each command with the line it was answered with.
sent = [line for _, lines in groups for line in lines]
printed = start(sent)
if printed is not None:
    answers = [line for line in printed if line != "vm: ready. Type help for the commands."]
    i = 0
    for about, lines in groups:
        said.append((about, f"sent: {len(lines)} commands, each shown with -> and vm's answer"))
        for line in lines:
            said.append((about, f"{short(line)} -> " + (answers[i] if i < len(answers) else "(no answer)")))
            i += 1
    if len(answers) > len(sent):
        said.append(("always", f"vm printed {len(answers) - len(sent)} lines more than the commands it was sent: each answer is one line"))
# Ten or more of one character in a row, such as (((( or 9999, is shown as the character, × and how many: a long run
# is easy to miscount when the print is copied.
said = [(about, re.sub(r"(\S)\1{9,}", lambda run: f"{run.group(1)}×{len(run.group(0))}", line)) for about, line in said]

# This step's lines are printed whole, and the others folded into one line with a fingerprint. --all prints all.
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
