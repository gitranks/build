# The quiet check: it runs mygit commands made from the seed, in a folder of its own, and prints what mygit said.
# It decides nothing: GitRanks compares.
import contextlib
import hashlib
import io
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import zlib

sys.stdout.reconfigure(encoding="utf-8", newline="\n")
step, seed, flag, folder = (sys.argv[1:] + ["", "1", "", ""])[:4]


# A crash's first line, with no path of the machine in it.
PLACES = [form for place in (os.getcwd(), tempfile.gettempdir()) for path in (place, os.path.realpath(place)) for form in (path, path.replace("\\", "/"))]


def cut(error):
    text = f"{type(error).__name__}: {error}".split("\n")[0]
    for place in PLACES:
        text = text.replace(place, "")
    return re.sub(r"(?:[A-Za-z]:)?[\\/]\S*[\\/]", "", text)


if flag != "--run":
    # A second copy, started with --run, runs mygit and writes what it said in a file. This one waits 20 s at most.
    run_in = tempfile.mkdtemp(prefix="mygit-check-")
    env = {**os.environ, "PYTHONIOENCODING": "utf-8"}
    try:
        code = subprocess.run([sys.executable, __file__, step, seed, "--run", run_in], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, env=env, timeout=20).returncode
    except subprocess.TimeoutExpired:
        code = None
    file = os.path.join(run_in, "said")
    said = [json.loads(line) for line in open(file, encoding="utf-8").read().split("\n") if line] if os.path.exists(file) else []
    if code is None:
        said.append(["always", "mygit did not stop, so the check stopped there"])
    elif code != 0:
        said.append(["always", "the check could not finish: run mygit by hand to see why"])
    shutil.rmtree(run_in, ignore_errors=True)
    shown = [line for line in said if flag == "--all" or line[0] in ("always", step)]
    if flag == "--all":
        print("all lines, printed with --all: never send this print, send the one without --all")
    for line in shown:
        print(line[1])
    folded = [line[1] for line in said if line not in shown]
    digest = hashlib.sha256("\n".join(folded).encode("utf-8")).hexdigest()[:8]
    if folded:
        print(f"{len(folded)} more lines (earlier steps' answers and the logs), fingerprint {digest}: to see them, add --all at the end of the check command")
    sys.exit(0)

n = 1
for ch in seed:
    n = (n * 31 + ord(ch)) % 2147483647


def pick(options):
    global n
    n = (n * 48271) % 2147483647 or 1
    return options[n % len(options)]


MYGIT, PROGRAM = os.path.abspath("mygit.py"), None
who = pick(["Ada", "Grace", "Alan"])
os.environ.update(GIT_AUTHOR_NAME=who, GIT_AUTHOR_EMAIL=f"{who.lower()}@example.com")
at, runs, about = os.path.join(folder, "repo"), 0, ""
os.mkdir(at)


def say(to, text):
    with open(os.path.join(folder, "said"), "a", encoding="utf-8") as file:
        file.write(json.dumps([to, text]) + "\n")


def tell(text):
    say(about, text)


def put(path, lines):
    with open(os.path.join(at, path), "w", encoding="utf-8", newline="") as file:
        file.write("".join(line + "\n" for line in lines))


def read(path):
    with open(os.path.join(at, path), "rb") as file:
        return file.read()


def show(path):
    if not os.path.exists(os.path.join(at, path)):
        return tell(f"{path} is not there")
    for line in read(path).decode().split("\n"):
        if line:
            tell(line)


def listing(path):
    found = []
    for e in os.scandir(os.path.join(at, path)):
        found += [path + e.name, *(listing(f"{path}{e.name}/") if e.is_dir() else [])]
    return sorted(found)


def files():
    return "the folder holds: " + ", ".join(p for p in listing("") if not p.startswith(".mygit/") and os.path.isfile(os.path.join(at, p)))


# Run mygit as `python mygit.py <words>` would, in this process: a fresh run of the file, its prints and exit caught.
# Each command is a minute after the one before, so each commit has a time of its own.
def run(to, *words):
    global runs, PROGRAM
    runs += 1
    data, code = io.BytesIO(), 0
    out = io.TextIOWrapper(data, encoding="utf-8", newline="\n", write_through=True)
    os.chdir(at)
    sys.argv = ["mygit.py", *words]
    os.environ["GIT_AUTHOR_DATE"] = f"{1767225600 + 60 * runs} +0000"
    with contextlib.redirect_stdout(out), contextlib.redirect_stderr(out):
        try:
            if PROGRAM is None:
                with open(MYGIT, encoding="utf-8") as source:
                    PROGRAM = compile(source.read(), MYGIT, "exec")
            exec(PROGRAM, {"__name__": "__main__", "__file__": MYGIT})
        except SystemExit as error:
            code = error.code if isinstance(error.code, int) else 0 if error.code is None else 1
            if isinstance(error.code, str):
                print(error.code, file=sys.stderr)
        except Exception as error:
            code = f"crashed: {cut(error)}"
    lines = [line for line in data.getvalue().decode("utf-8", "replace").split("\n") if line.strip()]
    if to == "setup" and code == 0:
        return lines
    where = "always" if isinstance(code, str) else to
    say(where, " ".join(["$ mygit", *(f'"{word}"' if " " in word else word for word in words)]))
    for line in lines[:30]:
        say(where, line.rstrip())
    if where == "always":
        say(where, f"mygit {code}")
        raise RuntimeError("crashed")
    if code:
        say(where, f"exit code {code}")
    return lines


def go(*words):
    return run(about, *words)


def quiet(*words):
    return run("setup", *words)


def commit(message):
    quiet("add", ".")
    return quiet("commit", "-m", message)


# A file, a branch that changes it, then main's own change.
def fork(file, start, name, theirs, ours):
    put(file, start)
    commit(f"start {file}")
    for words in [["branch", name], ["checkout", name]]:
        quiet(*words)
    put(file, theirs)
    commit(f"{file} on {name}")
    quiet("checkout", "main")
    put(file, ours)
    commit(f"{file} on main")


try:
    # The merge part uses a repository of its own: main and a branch, a commit on each.
    at = os.path.join(folder, "merge")
    os.mkdir(at)
    quiet("init")
    first, feature = pick(["buy milk", "call Sam", "fix the door"]), pick(["ideas", "draft", "travel"])
    put("notes.txt", [first])
    commit("start")
    tree = (quiet("write-tree") or ["none"])[0]
    lone = (quiet("commit-tree", tree, "-m", "a commit with no parent") or ["none"])[0]
    for words in [["branch", feature], ["checkout", feature]]:
        quiet(*words)
    put(f"{feature}.txt", [feature])
    commit(f"start {feature}")
    quiet("checkout", "main")
    put("hello.txt", ["hello"])
    commit("say hello")

    about = "find-the-merge-base"
    for pair in [["main", feature], [feature, "main"], ["main", lone]]:
        go("merge-base", *pair)

    about = "fast-forward"
    for words in [["branch", "fix"], ["checkout", "fix"]]:
        quiet(*words)
    put("notes.txt", [first, "fixed"])
    commit("fix the notes")
    quiet("checkout", "main")
    for _ in range(2):
        go("merge", "fix")
    tell(f"main and fix name one commit: {'yes' if read('.mygit/refs/heads/main') == read('.mygit/refs/heads/fix') else 'no'}")
    show("notes.txt")

    about = "merge-two-trees"
    go("merge", feature)
    go("cat-file", "-p", "HEAD")
    tell(files())

    about = "mark-the-conflicts"
    color, left = pick(["red", "green", "blue"]), pick(["left", "theirs", "other"])
    fork("color.txt", ["white"], left, [color], ["black"])
    go("merge", left)
    show("color.txt")
    go("commit", "-m", f"merge {left}")
    put("color.txt", [f"{color} and black"])
    quiet("add", "color.txt")
    go("commit", "-m", f"merge {left}")

    about = "merge-line-by-line"
    top = pick(["top", "upper", "first"])
    fork("list.txt", ["one", "two", "three"], top, ["ONE", "two", f"three on {top}"], ["one", "two", "three on main"])
    go("merge", top)
    show("list.txt")

    about = "history-is-a-graph"
    at = os.path.join(folder, "graph")
    os.mkdir(at)
    quiet("init")
    put("a.txt", ["a"])
    commit("a on main")
    quiet("branch", "side")
    for file, name in [["b", "side"], ["c", "main"], ["d", "side"], ["d", "main"]]:
        quiet("checkout", name)
        if file == "d" and name == "main":
            quiet("merge", "side")
        else:
            put(f"{file}.txt", [file])
            commit(f"{file} on {name}")
    go("log")
except Exception as error:
    if str(error) != "crashed":
        say("always", f"the check stopped: {cut(error)}")
sys.exit(0)
