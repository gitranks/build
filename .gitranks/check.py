# The quiet check: what search answers to files and commands made from the seed.
import hashlib
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
import unicodedata

sys.stdout.reconfigure(encoding="utf-8", newline="\n")
step = sys.argv[1] if len(sys.argv) > 1 else ""
n = 1
for ch in sys.argv[2] if len(sys.argv) > 2 else "1":
    n = (n * 31 + ord(ch)) % 2147483647


def pick(options):
    global n
    n = (n * 48271) % 2147483647 or 1
    return options[n % len(options)]


said = []  # each line to print, with its step or "always"
program = os.path.join(os.getcwd(), "search.py")
folder = tempfile.mkdtemp(prefix="search-check-")


def write(path, text, mode="wb"):
    os.makedirs(os.path.dirname(os.path.join(folder, path)), exist_ok=True)
    with open(os.path.join(folder, path), mode) as file:
        file.write(text.encode())


# One run of search; the answer to a line ~next between two sections starts the next.
deadline = time.monotonic() + 20
stopped = False


def session(sections):
    global stopped
    if stopped or not sections:
        return
    timeout = min(10, deadline - time.monotonic())
    if timeout < 0.5:
        stopped = True
        said.append(("always", "the check ran out of time: search took too long to answer"))
        return
    sent = "".join(("~next\n" if i else "") + "".join(command + "\n" for command in commands) for i, (_, commands) in enumerate(sections)).encode()
    env = {**os.environ, "PYTHONIOENCODING": "utf-8"}
    # Files, not pipes: a child left running can not hold the check.
    with tempfile.TemporaryFile() as out, tempfile.TemporaryFile() as err:
        try:
            code = subprocess.run([sys.executable, program], cwd=folder, input=sent, stdout=out, stderr=err, timeout=timeout, env=env).returncode
        except subprocess.TimeoutExpired:
            code = None
        out.seek(0)
        err.seek(0)
        stdout, stderr = out.read().decode("utf-8", "replace"), err.read().decode("utf-8", "replace")
    # NFC, so the sent line can be copied back as it is printed.
    lines = [["sent: " + (unicodedata.normalize("NFC", " | ".join(commands)) or "nothing")] for _, commands in sections]
    at = 0
    for line in stdout.split("\n"):
        if "~next" in line:
            at = min(at + 1, len(sections) - 1)
        elif line.strip():
            lines[at].append(line.rstrip())
    for (about, _), each in zip(sections, lines):
        said.extend((about, line) for line in each)
    # A crash's line, paths cut to file names.
    crash = [line for line in stderr.splitlines() if line[:1].isalpha() and "Error" in line.split(":")[0]]
    if crash:
        said.append(("always", "search crashed: " + re.sub(r"""(['"])[^'"]*[\\/]([^\\/'"]*)\1""", r"\1\2\1", crash[-1].strip())))
    if code is None:
        stopped = True
        said.append(("always", "search did not stop when its input ended, so the check stopped there"))
    elif code != 0:
        said.append(("always", f"search stopped with code {code}"))




# The files to search. notes.txt writes café as e and an accent mark (NFD).
animal = pick(["fox", "wolf", "bear"])
pet = pick(["cat", "hen", "pig"])
color = pick(["red", "grey", "brown"])
place = pick(["farm", "field", "lake"])
trap = {"cat": "Each cat is in our catalog.", "hen": "Then a hen laid an egg.", "pig": "A pigeon sat on a pig."}[pet]
Pet = pet[0].upper() + pet[1:]
write(f"docs/{animal}.txt", f"The {color} {animal} hunts at night. A {animal} can hear a mouse under the snow, and then the {animal} jumps.\n")
write(f"docs/{place}.txt", f"Life on the {place} starts early, and the farmer feeds the goats. Last week a {animal} came to the barn. The dog saw the {animal} and barked, and the {animal} ran into the woods. The farmer fixed the fence that same day, and since then no {animal} has come back to the {place}, but the dog still watches the woods every night.\n")
write(f"docs/{pet}s.txt", f"{Pet}s sleep for most of the day. Our black {pet} sat by the window and watched the birds. {trap}\n")
write("docs/notes.txt", f"Notes: the cafe\u0301 opens at seven. A {pet} sat on the black mat by the door.\n")
write("docs/garden.txt", f"A small mouse lives in the garden. It runs under the leaves and hides when the {animal} or the {pet} comes running.\n")
write("empty/readme.md", "No text here.\n")


# The next run's sections, one step's commands each.
sections = []


def add(about, commands):
    sections.append((about, commands))


def run():
    session(sections)
    sections.clear()


add(("what-you-will-build", "save-the-index"), [])
add(("scan-for-a-word", "an-inverted-index"), [f"search {animal}"])
add("read-a-folder", ["index docs", "index " + pick(["notes", "nowhere", "papers"]), "index empty", "index"])
add("rank-with-bm25", [f"search the {animal}", "rank tfidf", f"search the {animal}", "rank " + pick(["best", "idf", "bm"]), "rank bm25"])
add("scan-for-a-word", [f"search {animal}", f"search {pet}", f"search {Pet}", "search"])
sentence = pick(["The CAFÉ, the Cafe\u0301 and the café!", "Don't STOP: it's 9AM, Zoë.", "Ünïcödé, ÜNÏCÖDÉ and übung-42"])
add("split-into-words", [f"words {sentence}", f"search {pet}", f"search {Pet}s", "search café"])
add("an-inverted-index", ["index docs", f"search {animal}", "search " + pick(["Mouse", "SNOW", "woods"]), "search " + pick(["zebra", "moon", "piano"])])
add("and-or-queries", [f"search {animal} mouse", f"search {animal} OR {pet}", f"search {pet} black OR {animal} snow", "search OR"])
add("rank-by-count", [f"search the {animal}", "search " + pick(["black", "mouse", "dog"])])
add("rank-by-rarity", [f"search the {animal}", "rank tf", f"search the {animal}", "rank " + pick(["best", "bm25", "idf"])])
add("match-a-phrase", ["rank bm25", f"search black {pet}", f'search "black {pet}"', f'search "{pet} black"', f'search "{color} {animal}" OR "black mat"'])
add("show-a-snippet", [f"search {animal}", "search " + pick(["mouse", "snow", "door"])])
add("skip-stop-words", ["words " + pick(["The cat sat on the mat", "A fox is at the door", "It was the end of it"]), "index docs", "search the", f"search the {pet}"])
add("stem-the-words", ["words " + pick(["Foxes were running", "The puppies hopped", "Classes ended"]), f"search {pet}", "search running"])
# A restart: the next run reads index.json.
add("save-the-index", ["index " + pick(["docs", "./docs"])])
run()
said.append(("save-the-index", "index.json is there: " + ("yes" if os.path.exists(os.path.join(folder, "index.json")) else "no")))
add("save-the-index", [f"search {animal}"])
add("measure-the-index", ["stats"])
home = pick(["den", "hole", "nest"])
thing = pick(["moon", "rain", "wind"])
write(f"docs/{animal}.txt", f"It rests by day in a {home}.\n", "ab")
write(f"docs/{thing}.txt", f"The {thing} came back at night.\n")
add("index-only-changes", ["index docs", f"search {home}", f"search {thing}", f"search {animal}", "index docs"])
# shelf: docs with one file deleted.
shutil.copytree(os.path.join(folder, "docs"), os.path.join(folder, "shelf"))
os.remove(os.path.join(folder, f"shelf/{pet}s.txt"))
add("notice-deleted-files", ["index shelf", "search window", "stats"])
add("sorted-words", ["vocab " + pick(["ca", "s", "th"]), f"vocab {animal.upper()}", "vocab zz"])
add("search-by-prefix", [f"search {animal[:2]}*", "search " + pick(["mo", "wo", "sn"]) + f"* OR {thing}"])
add("complete-as-you-type", ["complete t", "complete", "complete zz"])
add("edit-distance", ["distance " + pick(["kitten sitting", "flaw lawn", "book back"]), f"distance {animal} " + pick(["fix", "bowl", "elf"]), "distance one"])
typo = {"fox": "foks", "wolf": "wolv", "bear": "beer"}[animal]
add("did-you-mean", [f"search {animal} OR {typo}", f"search {typo}", "search " + pick(["mouce", "gardn", "wods"]), f"search {typo} " + pick(["snoww", "nigth"]) + " than", "search mousezzz"])
add("search-with-typos", [f"search {typo}~", "search " + pick(["gardn", "farmerr", "watchs"]) + "~"])
add("fewer-comparisons", [f"search {typo}", f"search {typo}~", f"search {home}"])
# Last, since exit stops search; the run before ends with its input.
add("read-commands", ["help", "", pick(["fly", "hello", "find"]) + " away", "exit", "help"])
run()

shutil.rmtree(folder, ignore_errors=True)

# A crash or hang first, this step's lines, the rest folded. --all prints all.
every = sys.argv[3:4] == ["--all"]
def seen(about):
    return every or about in ("always", step) or (isinstance(about, tuple) and step in about)


said.sort(key=lambda line: line[0] != "always")
shown = [text for about, text in said if seen(about)]
other = [text for about, text in said if not seen(about)]
if every:
    print("all lines, printed with --all: never send this print, send the one without --all")
for text in shown:
    print(text)
if other:
    digest = hashlib.sha256("\n".join(other).encode()).hexdigest()[:8]
    print(f"{len(other)} more lines (earlier steps' answers and the logs), fingerprint {digest}: to see them, add --all at the end of the check command")
