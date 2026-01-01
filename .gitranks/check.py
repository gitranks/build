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


try:
    about = "what-you-will-build"
    go()
    go(pick(["push", "pull", "clone"]))

    about = "make-a-repository"
    go(pick(["status", "log", "add"]))
    go("init")
    go("init")
    tell(f".mygit holds: {', '.join(listing('.mygit/'))}")
    tell(f"HEAD says: {read('.mygit/HEAD').decode().strip()}")

    about = "hash-a-file"
    word = pick(["notes", "plan", "todo"])
    first, second = pick(["buy milk", "call Sam", "fix the door"]), pick(["pay rent", "book a table", "walk"])
    put(f"{word}.txt", [first, second])
    put("copy.txt", [first, second])
    put("hello.txt", ["hello"])
    for file in [f"{word}.txt", "hello.txt", "copy.txt", "missing.txt"]:
        go("hash-object", file)

    about = "store-an-object"
    blob = (go("hash-object", "-w", f"{word}.txt") or ["none"])[0]
    go("hash-object", "-w", "copy.txt")
    stored = [path for path in listing(".mygit/objects/") if len(path.split("/")) == 4]
    tell(f".mygit/objects holds: {', '.join(stored) or 'nothing'}")
    data = b"not zlib\0"
    with contextlib.suppress(Exception):
        data = zlib.decompress(read(stored[0]))
    head, body = data[: data.index(b"\0")], data[data.index(b"\0") + 1 :]
    tell(f'unzipped: "{head.decode()}", a zero byte, then {f"the bytes of {word}.txt" if body == read(f"{word}.txt") else "other bytes"}')

    about = "read-an-object"
    for words in [["-t", blob[:6]], ["-p", blob[:6]], ["-p", "0000"]]:
        go("cat-file", *words)

    about = "stage-files"
    doc = pick(["guide", "faq", "ideas"])
    os.mkdir(os.path.join(at, "docs"))
    put(f"docs/{doc}.md", [f"# {doc}"])
    go("add", f"{word}.txt", f"docs/{doc}.md")
    tell("the index holds:")
    show(".mygit/index")
    go("add", "nothing.txt")

    about = "write-a-tree"
    put("docs.md", ["# docs"])
    go("add", "docs.md")
    root = (go("write-tree") or ["none"])[0]
    go("write-tree")

    about = "read-a-tree"
    go("cat-file", "-t", root)
    entries = go("cat-file", "-p", root)
    go("cat-file", "-p", next((line.split(" ")[2] for line in entries if line.endswith(" docs")), "none"))

    about = "make-a-commit"
    message = pick(["first commit", "start the list", "my notes"])
    lone = (go("commit-tree", root, "-m", message) or ["none"])[0]
    after = (go("commit-tree", root, "-p", lone[:7], "-m", "a second one") or ["none"])[0]
    go("cat-file", "-p", after)

    about = "commit-and-move-the-branch"
    go("commit", "-m", message)
    tell(f"HEAD says: {read('.mygit/HEAD').decode().strip()}")
    tell("refs/heads/main holds:")
    show(".mygit/refs/heads/main")
    go("commit", "-m", message)

    about = "read-the-history"
    third = pick(["clean the bike", "send the forms", "read a book"])
    put(f"{word}.txt", [first, second, third])
    quiet("add", f"{word}.txt")
    go("commit", "-m", f"add {third}")
    go("log")

    about = "find-what-changed"
    put(f"{word}.txt", [first, third])
    os.remove(os.path.join(at, f"docs/{doc}.md"))
    go("status")

    about = "staged-or-not"
    for words in [["add", f"{word}.txt"], ["status"], ["add", "."], ["commit", "-m", "tidy up"], ["status"]]:
        go(*words)

    about = "diff-the-lines"
    put(f"{word}.txt", [first, pick(["NOW: call the bank", "LATER: wash the car"]), third, pick(["walk the dog", "plan a trip"])])
    go("diff")
    commit("more to do")

    about = "make-a-branch"
    feature = pick(["ideas", "draft", "travel"])
    for words in [[], [feature], [feature], []]:
        go("branch", *words)
    go("cat-file", "-t", feature)

    about = "switch-branches"
    go("checkout", feature)
    put(f"{feature}.txt", [pick(["a new idea", "a rough draft", "a trip plan"])])
    quiet("add", ".")
    go("commit", "-m", f"start {feature}")
    for name in ["main", feature]:
        go("checkout", name)
        tell(files())

    about = "keep-changes-safe"
    put(f"{word}.txt", [first, "a change of mine"])
    go("checkout", "main")
    tell(f"{word}.txt still holds the change: {'yes' if b'of mine' in read(f'{word}.txt') else 'no'}")
    commit("keep my change")
    go("checkout", "main")
    put(f"{feature}.txt", ["not tracked here"])
    go("checkout", feature)
    os.remove(os.path.join(at, f"{feature}.txt"))

    about = "ignore-files"
    ext, out = pick(["log", "tmp", "bak"]), pick(["build", "dist", "out"])
    put(".mygitignore", ["# made by the check", f"*.{ext}", f"{out}/", "hello.*"])
    put(f"debug.{ext}", ["noise"])
    os.mkdir(os.path.join(at, out))
    put(f"{out}/app.js", ["built"])
    put("hello.txt", ["hello, world"])
    put(f"{pick(['memo', 'idea', 'draft'])}.md", ["# not ignored"])
    for words in [["status"], ["add", "."], ["status"]]:
        go(*words)
    quiet("commit", "-m", "ignore what is built")

    about = "write-safely"
    put(f"{word}.txt", [first, "written safely"])
    open(os.path.join(at, ".mygit/index.lock"), "w").close()
    go("add", f"{word}.txt")
    os.remove(os.path.join(at, ".mygit/index.lock"))
    for words in [["add", f"{word}.txt"], ["status"]]:
        go(*words)
    tell(f".lock files left in .mygit: {', '.join(p for p in listing('.mygit/') if p.endswith('.lock')) or 'none'}")
    quiet("commit", "-m", "say hello again")
except Exception as error:
    if str(error) != "crashed":
        say("always", f"the check stopped: {cut(error)}")
sys.exit(0)
