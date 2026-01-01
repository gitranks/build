# The quiet check of a step: it starts sheet, sends it commands made from the seed, and prints what sheet answered.
# It decides nothing: GitRanks compares the print with what it expects.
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
root = tempfile.mkdtemp(prefix="sheet-check-")
SHEET = os.path.abspath("sheet.py")
# One run of sheet: each group of commands goes after the line check, which sheet does not know, so its answer says
# where the group's answers start. All the runs get 20 seconds; a sheet that does not stop ends the check.
deadline = time.monotonic() + 20
stopped = False


def run(folder, groups, head="read-commands"):
    global stopped
    timeout = min(8, deadline - time.monotonic())
    if not stopped and timeout < 0.5:
        said.append(("always", "the check ran out of time: sheet took too long to answer"))
    if stopped or timeout < 0.5:
        stopped = True
        return
    os.makedirs(os.path.join(root, folder), exist_ok=True)
    sent = "\n".join(line for _, lines in groups for line in ["check", *lines, ""]).encode()
    env = {**os.environ, "PYTHONIOENCODING": "utf-8"}
    # Files, not pipes: a program sheet started and left running can not keep the check waiting.
    with tempfile.TemporaryFile() as out, tempfile.TemporaryFile() as err:
        try:
            code = subprocess.run([sys.executable, SHEET], input=sent, stdout=out, stderr=err, timeout=timeout, env=env, cwd=os.path.join(root, folder)).returncode
        except subprocess.TimeoutExpired:
            code = None
        out.seek(0)
        err.seek(0)
        stdout, stderr = out.read().decode("utf-8", "replace"), err.read().decode("utf-8", "replace")
    g = -1
    for line in stdout.split("\n"):
        if line.startswith("unknown command: check") and g < len(groups) - 1:
            g += 1
            said.append((groups[g][0], "sent: " + " | ".join(groups[g][1])))
        elif line.strip():
            said.append((head if g < 0 else groups[g][0], line.rstrip()))
    for g in range(g + 1, len(groups)):
        said.extend([(groups[g][0], "sent: " + " | ".join(groups[g][1])), (groups[g][0], "sheet stopped before these commands")])
    # A crash's line, each path in it cut to its file's name: a path in quotes may hold spaces.
    crash = next((line for line in stderr.split("\n") if re.match(r"[A-Za-z]*Error\b", line)), None)
    if crash:
        crash = re.sub(r"""(['"])[^'"]*[\\/]([^\\/'"]*)\1""", r"\1\2\1", crash.strip())
        said.append(("always", "sheet crashed: " + re.sub(r"(?:[A-Za-z]:)?[\\/]\S*[\\/]([^\\/\s]+)", r"\1", crash)))
    if code is None:
        said.append(("always", "sheet did not stop when its input ended, so the check stopped there"))
    elif code != 0:
        said.append(("always", f"sheet stopped with code {code}"))
    stopped = code is None


groups = []  # each step's commands, all sent to one sheet, in order
groups.append(("set-and-get", ["set a1 hello", f"set {pick(['B2', 'C7', 'D4'])} {pick(['one  two', 'Ada', '42 cats'])}", "get A1", "get Q9", "set B9", "get"]))
groups.append(("cell-addresses", [f"get {pick(['AA10', 'AB3', 'ZZ1'])}", f"set {pick(['A0', '1A', 'ABCD1'])} x", f"get {pick(['A01', 'b'])}", "get"]))
groups.append(("numbers-and-text", [f"set C1 {pick(['007', '2.50', '-0'])}", f"set C2 {pick(['0.123456', '1.99996', '-3.14159'])}", f"set C3 {pick(['12abc', '1,000', '1e5'])}", f"set C4 {pick(['0001234567890123456', '9007199254740993'])}"]))
groups.append(("show-the-grid", [f"set AA{pick([1, 2])} {pick(['far', 'right'])}", "show"]))
tokens = [f"tokens ={pick(['a1*(2+$B$3)', 'SUM(A1:B2)/-4.5', 'IF(A1>=2,1,0)'])}", f"tokens {pick(['1 + 2 # 3', '=A1 & B1', '=5%'])}"]
groups.append(("cut-into-tokens", [*tokens, "tokens", f"set D1 ={pick(['1 + 2*3', '7 - 2 / 4'])}"]))
groups.append(("parse-with-precedence", [f"tree ={pick(['1+2*3', '2*3-4/5', '8-4-2'])}", f"tree {pick(['1+', '2 3', '*4'])}"]))
groups.append(("parentheses-and-minus", [f"tree ={pick(['(1+2)*3', '2*(3-4)/5', '8-(4-2)'])}", f"tree =-{pick([2, 7])}*-(3+4)", "tree =(1+2"]))
E = [pick(["1+2*3", "2*-3+10", "-(4-6)*3"]), pick(["7/2", "1/3", "2/3"]), "0.1+0.2", pick(["1/0", "2/(1-1)"])]
E += [pick(["99999999*99999999", "1000000*1000000000"]), pick(["1+", "(2*3"])]
groups.append(("work-it-out", [f"set E{i + 1} ={formula}" for i, formula in enumerate(E)]))
F = [f"set F{i + 2} {formula}" for i, formula in enumerate(["=F1+F1", "=F2+F2", "=F3+F3"])]
groups.append(("read-other-cells", [f"set F1 {pick([2, 3, 5])}", *F, "get F4", "set F5 =A1*2", "set F6 =E4+1", f"set F7 ={pick(['G9', 'Z99'])}+1"]))
groups.append(("keep-the-values", ["get F4", "get F4", f"set {pick(['H1', 'H2'])} 1", "get F4"]))
groups.append(("who-reads-whom", ["deps F2", f"deps {pick(['F1', 'A1', 'E4'])}", f"deps {pick(['Q1', 'Z9'])}", "set F3 =F1*10", "deps F2", "set F3 =F2+F2", "set G1 =F1+1", "deps F1"]))
groups.append(("recalculate-what-changed", [f"set F1 {pick([4, 6, 10])}", f"set {pick(['H1', 'H2'])} 2", "set G1 =F2+F3", "set F1 1"]))
groups.append(("find-a-cycle", ["set I1 =I2+1", "set I2 =I1*2", "set I3 =I1+1", "set I5 =1/0+I2", f"set I1 {pick([5, 7])}", f"set I4 ={pick(['I4+1', 'I4*2'])}"]))
SUM = ["SUM(1, 2*3, F1)", pick(["TOTAL(1)", "price*2", "SUMM(F1)"]), "SUM()", pick(["SUM(1,", "SUM(1 2)"])]
groups.append(("call-a-function", [f"set M{i + 1} ={formula}" for i, formula in enumerate(SUM)]))
L = [f"set L1 {pick([2, 3, 5])}", f"set L2 {pick([10, 20])}", "set L3 words", "set M5 =SUM(L1:L3)", f"set L3 {pick([1, 4])}"]
groups.append(("sum-a-range", [*L, "set M6 =L1:L2"]))
M = ["AVERAGE(L1:L3)", "MIN(L1:L3)+MAX(L1:L3)*10", "COUNT(L1:L3, A1:A3)", f"AVERAGE({pick(['N1:N3', 'Q5:Q9'])})", "IF(L1>L2, L1, L2)"]
M.append(f"IF({pick(['L1<>L1', 'L1>=L2*100'])}, 1/0, {pick([42, 7])})")
groups.append(("more-functions-and-if", [f"set M{i + 7} ={formula}" for i, formula in enumerate(M)]))
file = pick(["book.sheet", "week.sheet", "my.sheet"])
groups.append(("save-to-a-file", ["save", f"save {file}"]))
groups.append(("read-commands", ["help", "", f"{pick(['fly', 'hello', 'sum'])} away", "exit", "help"]))  # last: exit stops sheet
run("main", groups)
saved = os.path.join(root, "main", file)
if os.path.exists(saved):
    with open(saved, encoding="utf-8", newline="") as lines:
        said.extend(("save-to-a-file", f"{file}: {line}") for line in lines.read().split("\n") if re.match(r"(C1|C4|D1|E2|M5) ", line))
run("main", [("load-it-back", [f"load {pick(['missing.sheet', 'none.sheet'])}", f"load {file}", "get M5", "get C1"])], "setup")
shutil.rmtree(root, ignore_errors=True)

# What this step adds is printed whole. Every other line goes into one line with a fingerprint (a hash), so the
# print stays short. With --all, every line is printed, after a first line that says this print is only to look at.
every = len(sys.argv) > 3 and sys.argv[3] == "--all"


def shown(line):
    return every or line[0] in ("always", step)


if every:
    print("all lines, printed with --all: never send this print, send the one without --all")
for line in said:
    if shown(line):
        print(line[1])
other = [text for about, text in said if not shown((about, text))]
if other:
    digest = hashlib.sha256("\n".join(other).encode("utf-8")).hexdigest()[:8]
    print(f"{len(other)} more lines (earlier steps' answers and the logs), fingerprint {digest}: to see them, add --all at the end of the check command")
