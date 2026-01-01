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
part = []  # the part's own commands, sent to another sheet
os.makedirs(os.path.join(root, "part"))


def write(name, lines):
    with open(os.path.join(root, "part", name), "w", encoding="utf-8", newline="\n") as out:
        out.write("\n".join(lines) + "\n")


part.append(("move-the-cells", [f"set A1 {pick([2, 3])}", f"set A2 {pick([10, 20])}", "set A3 =A1+A2", "insert row 2", "get A4", "show", f"insert row {pick(['0', 'two'])}"]))
part.append(("move-the-references", ["set B1 =SUM(A1:A4)", "set C1 =$A$1*2", f"insert row {pick([1, 3])}"]))
write("rows.sheet", [f"A1 {pick([1, 2])}", f"A2 {pick([10, 20])}", "A3 100", "B1 =A2*2", "B4 =A1+A3"])
part.append(("delete-a-row", ["load rows.sheet", "delete row 2", "get B1", "get B3"]))
write("range.sheet", ["A1 1", "A2 2", "A3 3", "A4 4", "C6 =SUM(A1:A4)", "C7 =SUM(A2:B2)"])
part.append(("shrink-a-range", ["load range.sheet", f"delete row {pick([1, 2, 4])}", "get C5", "get C6"]))
write("columns.sheet", ["A1 1", "B1 2", "C1 =SUM(A1:B1)", "D1 =$B$1*10"])
part.append(("rows-and-columns", ["load columns.sheet", "insert column B", f"delete column {pick(['A', 'C'])}"]))
copies = [f"set K1 {pick([2, 3])}", f"set K2 {pick([5, 7])}", "set L1 =K1*$K$1", "copy L1 L2", "set L3 =SUM(K1:K2)", "copy L3 M3", "copy L1 A9"]
part.append(("copy-a-formula", [*copies, f"copy {pick(['Q9', 'X1'])} P5"]))  # last: its cells are its own
run("part", part, "setup")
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
