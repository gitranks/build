# The quiet check of a step: it starts minish in a folder of its own, sends it one line for each case, and prints
# each line after a $ with what came back, as a terminal shows them. It decides nothing: GitRanks compares the print.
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
MINISH = os.path.abspath("minish.py")
if not os.path.exists(MINISH):
    print("minish.py is not in this folder: run the check in the build's folder")
    sys.exit(0)
folder = tempfile.mkdtemp(prefix="minish-check-")
work = os.path.join(folder, "work")  # the folder minish runs in
os.mkdir(work)
shutil.copytree("tools", os.path.join(work, "tools"), ignore=shutil.ignore_patterns("__pycache__"))

# A line as the print shows it: the check's folder as <folder>, the runtime as <python>, and / between folders.
places = sorted({os.path.realpath(work), work}, key=len, reverse=True)
swaps = [(place, "<folder>") for place in places] + [(sys.executable, "<python>")]
flags = re.I if os.name == "nt" else 0


def clean(line):
    out = line
    for place, name in swaps:
        out = re.sub(re.escape(place), lambda _: name, out, flags=flags)
    return line if out == line else out.replace("\\", "/")


# The cases: each one line for minish, with the step it is about and the files to show after it.
cases = []
exits = []


def line(about, text, files=()):
    cases.append({"about": about, "text": text, "files": files})


MARK = "echo check-mark-4417"  # the line after each case: what it prints says the case's answer ended
line("read-a-line", f"{pick(['fly', 'jump', 'sing'])}-now {pick(['away', 'high', 'fast'])}")
line("read-a-line", "   ")
line("read-a-line", f"   {pick(['hello', 'stop', 'list'])}-there   ")
line("echo-and-exit", f"echo {pick(['hello world', 'one   two    three', 'a b   c'])}")
line("echo-and-exit", f"echo-all {pick(['hi', 'loud'])}")
line("echo-and-exit", f"  echo   {pick(['spaces', 'gaps'])}   at   the   ends  ")
w = pick(["red", "blue", "green"])
w2 = pick(["sky", "sea", "sun"])
line("escape-a-character", f"echo {w}\\ \\ \\ {w2}")
sum_ = pick(["2\\*3", "a\\?b"])
line("escape-a-character", f"echo back\\\\slash it\\'s {sum_}")
line("escape-a-character", "echo end\\")
line("single-quotes", f"echo '{w}    {w2}'")
line("single-quotes", "echo 'a\\b' '' c")
line("single-quotes", f"echo '{pick(['don', 'can', 'won'])}'\\''t'")
line("single-quotes", f"echo '{pick(['not closed', 'half'])}")
line("double-quotes", f'echo "{w}   {w2}" "it\'s"')
line("double-quotes", f'echo "say \\"{pick(["hi", "yes", "no"])}\\"" "a\\b"')
line("double-quotes", "echo \"'\"'\"'")
line("double-quotes", f'echo "{pick(["half", "open"])}')
name = pick(["GREETING", "COLOR", "CITY"])
line("variables", f"export {name}={pick(['hello', 'teal', 'Kyiv'])}")
line("variables", f"echo ${name} \"${name}\" '${name}'")
line("variables", f'export SPACED="{pick(["a   b", "x  y  z"])}"')
line("variables", "echo [$SPACED]")
line("variables", f"echo [$NO_SUCH_{pick(['THING', 'NAME'])}] cost \\$5 $")
line("variables", f"export {pick(['1BAD', 'NO-DASH'])}=x")
a = pick([6, 7, 12])
line("run-a-program", f'$PY -c "print({a} * {pick([7, 9, 11])})"')
line("run-a-program", f"export WHO={pick(['Ada', 'Linus', 'Grace'])}")
line("run-a-program", f"$PY -c \"import os, sys; print(sys.argv[1] + '|', 'hi', os.environ['WHO'])\" \"two  {w}\"")
line("run-a-program", f"nosuch{pick(['thing', 'tool', 'program'])}")
line("several-commands", f"echo one; echo two;echo {pick(['three', 'more'])}")
line("several-commands", "echo \"a;b\" c\\;d 'e;f'")
line("several-commands", "$PY -c \"print('first')\"; echo then")
line("several-commands", f"echo {w};;echo {w2};")
code = pick([3, 5, 42])
exits += [{"about": "exit-codes", "text": f"exit {pick([3, 7, 42])}"}, {"about": "exit-codes", "text": "echo after"}]
line("exit-codes", f'$PY -c "raise SystemExit({code})"; echo $?')
line("exit-codes", "nosuch; echo $?")
line("exit-codes", "echo ok; echo $?")
line("exit-codes", f"exit {pick(['abc', '3x', '-1'])}; echo $?")
folder_name = pick(["notes", "songs", "boxes"])
os.makedirs(os.path.join(work, folder_name), exist_ok=True)
for file in ["b.txt", "a.txt", "ab.txt", "c.md", ".hidden.txt"]:
    open(os.path.join(work, folder_name, file), "w").close()
line("cd-and-pwd", f"cd {folder_name}; pwd; cd ..; pwd")
line("cd-and-pwd", f"cd {pick(['nowhere', 'lost'])}; echo $?")
line("cd-and-pwd", f"$PY -c \"import os; os.chdir('{folder_name}')\"; pwd")
line("and-and-or", "echo a && echo b || echo c")
line("and-and-or", f"nosuch || echo {pick(['fallback', 'plan b'])}")
line("and-and-or", f'$PY -c "raise SystemExit({code})" && echo yes || echo failed with $?')
line("and-and-or", 'echo one && $PY -c "raise SystemExit(2)" && echo never; echo code $?')
f = pick(["notes", "list", "out"])
line("write-to-a-file", f"$PY -c \"print('{w}')\" > {f}.txt", [f"{f}.txt"])
line("write-to-a-file", f"echo {w2} > echo.txt", ["echo.txt"])
line("write-to-a-file", f"echo x {pick(['>', '; echo y >'])}")
line("write-to-a-file", '$PY -c "print(1)" > no/such/folder/x.txt; echo $?')
line("builtins-write-too", f"echo {w} > b.txt; echo {pick(['more', 'again'])} >> b.txt", ["b.txt"])
line("builtins-write-too", "pwd > p.txt", ["p.txt"])
line("read-from-a-file", f"echo {w} > in.txt; $PY tools/upper.py < in.txt")
line("read-from-a-file", f"$PY tools/upper.py < {pick(['missing', 'gone'])}.txt; echo $?")
line("read-from-a-file", f"echo < in.txt {w2}")
line("pipes", f"$PY -c \"print('{w2}')\" | $PY tools/upper.py")
line("pipes", f"echo x {pick(['|', '| | echo y'])}")
line("builtins-in-pipes", f"echo {a} {w2} | $PY tools/head.py | $PY tools/upper.py")
line("builtins-in-pipes", "cd nowhere | $PY tools/upper.py; echo $?")
line("close-the-pipe", "$PY tools/yes.py | $PY tools/head.py")
line("close-the-pipe", f"$PY tools/yes.py | echo {w}")
line("close-the-pipe", "$PY tools/yes.py | nosuch; echo $?")
line("errors-apart", f"cd {pick(['nowhere', 'lost'])} > o.txt", ["o.txt"])
line("errors-apart", "$PY -c \"import sys; print('oops', file=sys.stderr); print('fine')\" 2> e.txt", ["e.txt"])
line("errors-apart", "nosuch 2> e2.txt; echo $?", ["e2.txt"])
line("errors-apart", "cd nowhere 2> e3.txt", ["e3.txt"])
line("wildcards", f"cd {folder_name}; echo *.txt; echo ?.txt; echo *.{pick(['csv', 'png'])}; cd ..")
line("wildcards", f"cd {folder_name}; echo '*.txt' \"?.md\" \\*; cd ..")
line("wildcards", f'export P="*.md"; cd {folder_name}; echo $P; cd ..')
line("wildcards", f'cd {folder_name}; $PY -c "import sys; print(len(sys.argv) - 1)" *; cd ..')

# Start minish with these lines as its input. Its output and its errors go to one file, in the order they came, as
# on a screen. Files, not pipes: a program minish started and left running can not keep the check waiting. All the
# runs together get 22 seconds.
deadline = time.monotonic() + 22
ENV = {**os.environ, "PYTHONIOENCODING": "utf-8"}


def session(lines):
    with open(os.path.join(folder, "in.txt"), "w", encoding="utf-8", newline="") as file:
        file.write("".join(text + "\n" for text in lines))
    with open(os.path.join(folder, "in.txt"), "rb") as given, open(os.path.join(folder, "out.txt"), "wb") as out:
        try:
            code = subprocess.run([sys.executable, MINISH], cwd=work, stdin=given, stdout=out, stderr=subprocess.STDOUT, env=ENV, timeout=max(1, deadline - time.monotonic())).returncode
        except subprocess.TimeoutExpired:
            code = None
    with open(os.path.join(folder, "out.txt"), "rb") as out:
        text = out.read().decode("utf-8", "replace").removesuffix("\n")
    return code, [line.rstrip() for line in text.split("\n")] if text else []


# A file a case wrote, as it is after the run.
def shown_file(about, file):
    path = os.path.join(work, file)
    if not os.path.exists(path):
        lines = ["(no such file)"]
    else:
        with open(path, "rb") as given:
            text = given.read().decode("utf-8", "replace").replace("\r", "")
        lines = text[:-1].split("\n") if text.endswith("\n") else text.split("\n") if text else ["(empty)"]
    return [(about, f"{file}: {clean(line)}") for line in lines]


# Print a run: each case's line after a $, then what minish printed for it, up to the mark that follows the case.
# A crash's lines are cut, and its error kept with each path cut to its file's name.
def show(run, cases, first, end):
    code, lines = run
    chunks = [[]]
    for line in lines:
        if "check-mark-4417" in line:
            chunks.append([])
        else:
            chunks[-1].append(line)
    crashes = []
    for k, chunk in enumerate(chunks):
        at = next((n for n, line in enumerate(chunk) if re.match(r"(file:///|node:\w|\[eval\]|Traceback \(most recent call last\)|([A-Za-z]:)?[\\/].*:\d+$)", line)), -1)
        if at < 0:
            crashes.append(None)
            continue
        error = next((line for line in chunk[at:] if re.match(r"[\w.]*(Error|Exception)\b", line)), chunk[at])
        chunks[k] = chunk[:at]
        crashes.append(clean(re.sub(r"""(['"])[^'"]*[\\/]([^\\/'"]*)\1""", r"\1\2\1", error)))
    own = code not in (0, None) and crashes[-1]

    def after(k, about):
        if crashes[k] and not (own and k == len(chunks) - 1):
            said.append((about, f"a program it ran crashed: {crashes[k]}"))

    if first:
        said.extend((first, clean(line)) for line in chunks[0])
        after(0, first)
    for k, one in enumerate(cases):
        at = k + (1 if first else 0)
        if at >= len(chunks):
            break
        said.append((one["about"], f"$ {one['text']}".rstrip()))
        said.extend((one["about"], clean(text)) for text in chunks[at])
        after(at, one["about"])
        for file in one.get("files", ()):
            said.extend(shown_file(one["about"], file))
    if own:
        said.append(("always", f"minish crashed: {own}"))
    if code is None:
        said.append(("always", "minish did not stop when its input ended, so the check stopped there"))
    elif end:
        said.append((end, f"minish stopped with code {code}"))


main = session([MARK] + [text for one in cases for text in (one["text"], MARK)])
show(main, cases, "what-you-will-build", None)
if exits and main[0] is not None:
    show(session([text for one in exits for text in (one["text"], MARK)]), exits, None, exits[0]["about"])
shutil.rmtree(folder, ignore_errors=True)

# What this step adds is printed whole. Every other line goes into one line with a fingerprint (a hash), so the
# print stays short. With --all, every line is printed, after a first line that says this print is only to look at.
every = len(sys.argv) > 3 and sys.argv[3] == "--all"


def shown(line):
    return every or line[0] == "always" or line[0] == step


if every:
    print("all lines, printed with --all: never send this print, send the one without --all")
for line in said:
    if shown(line):
        print(line[1])
other = [text for about, text in said if not shown((about, text))]
if other:
    digest = hashlib.sha256("\n".join(other).encode("utf-8")).hexdigest()[:8]
    print(f"{len(other)} more lines (earlier steps' answers and the logs), fingerprint {digest}: to see them, add --all at the end of the check command")
