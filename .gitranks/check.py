# The quiet check of a step: it runs sql with statements made from the seed and prints what sql answered.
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


said = []  # each line to print, with the step it is about, "setup" or "always"
root = tempfile.mkdtemp(prefix="sql-check-")
folders = 0


def folder():
    global folders
    folders += 1
    os.makedirs(os.path.join(root, str(folders)))
    return os.path.join(root, str(folders))


SQL = os.path.abspath("sql.py")
# One run of sql: the setup, then each group of statements after .check, whose error says whose answers follow
# (a plain run: one group, no .check). All the runs get 20 s, 10 under the replay's; a sql that does not stop ends it.
deadline = time.monotonic() + 20
stopped = False


def run(groups, setup=(), dir=None, quiet=False, plain=False, files=(), head="setup"):
    global stopped
    timeout = min(5, deadline - time.monotonic())
    if stopped or timeout < 0.5:
        if not stopped:
            said.append(("always", "the check ran out of time: sql took too long to answer"))
        stopped = True
        return
    dir = dir or folder()
    for file in files:
        if os.path.exists(file):
            shutil.copyfile(file, os.path.join(dir, file))
    if setup:
        said.append(("setup", "set up: " + " | ".join(setup)))
    sent = "\n".join([*setup, *[line for _, lines in groups for line in (lines if plain else [".check", *lines])], ""]).encode()
    env = {**os.environ, "PYTHONIOENCODING": "utf-8"}
    # Files, not pipes: a program sql started and left running can not keep the check waiting.
    with tempfile.TemporaryFile() as out, tempfile.TemporaryFile() as err:
        try:
            code = subprocess.run([sys.executable, SQL], input=sent, stdout=out, stderr=err, timeout=timeout, env=env, cwd=dir).returncode
        except subprocess.TimeoutExpired:
            code = None
        out.seek(0)
        err.seek(0)
        stdout, stderr = out.read().decode("utf-8", "replace"), err.read().decode("utf-8", "replace")
    g = 0 if plain else -1
    if plain:
        said.append((groups[0][0], "sent: " + " | ".join(groups[0][1])))
    for line in stdout.split("\n"):
        if not plain and line.startswith("error: unknown command .check") and g < len(groups) - 1:
            g += 1
            said.append((groups[g][0], "sent: " + " | ".join(groups[g][1])))
        elif line.strip():
            said.append((head if g < 0 else "setup" if quiet and line.startswith("sql: ready") else groups[g][0], line.rstrip()))
    for about, lines in groups[g + 1 :]:
        said.extend([(about, "sent: " + " | ".join(lines)), (about, "sql stopped before these statements")])
    crash = [line for line in stderr.splitlines() if line[:1].isalpha() and "Error" in line.split(":")[0]]
    if crash:
        line = re.sub(r"""(['"])[^'"]*[\\/]([^\\/'"]*)\1""", r"\1\2\1", crash[-1].strip())
        said.append(("always", "sql crashed: " + re.sub(r"(?:[A-Za-z]:)?[\\/]\S*[\\/]([^\\/\s]+)", r"\1", line)))
    if code is None:
        said.append(("always", "sql did not stop when its input ended, so the check stopped there"))
    elif code != 0:
        said.append(("always", f"sql stopped with code {code}"))
    stopped = code is None


def one(about, lines, **options):
    run([(about, lines)], plain=True, **options)


def size(file):
    return os.path.getsize(file) if os.path.exists(file) else 0


def lines_of(about, file, start=0):
    text = ""
    if os.path.exists(file):
        with open(file, "rb") as f:
            text = f.read()[start:].decode("utf-8", "replace")
    for line in [line for line in text.split("\n") if line]:
        said.append((about, f"{os.path.basename(file)}: {line}"))


one("what-you-will-build", [pick(["SELECT * FROM people", "CREATE TABLE t (a INT)", "DROP TABLE t"]), ".exit", "SELECT 1"])
commands = [".help", pick(["select * from t", "Drop table t"]), "", pick([".quit", ".show"]), ".exit", ".help"]
early = []
early.append(("split-into-tokens", [f".tokens SELECT name FROM t WHERE age >= {pick([-7, -30])} AND name != 'it''s';", ".tokens SELECT 'Ada", ".tokens a " + pick(["#", "@", "?"]) + " b", "hello world"]))
t = pick(["books", "songs", "cities"])
early.append(("read-a-statement", [f"CREATE TABLE {t} (id INT, name TEXT)", pick(["CREATE TABLE t id INT", "CREATE t (id INT)"]), "CREATE TABLE t (id INT,"]))
P = "CREATE TABLE people (id INT, name TEXT, city TEXT, age INT)"
early.append(("create-a-table", [P, f"CREATE TABLE {t} (id INT)", "CREATE TABLE people (id INT)", "CREATE TABLE x (a INT) " + pick(["extra", ";;"])]))
names = [pick(["Ada", "Grace", "Zoë"]), pick(["Alan", "Ken"]), pick(["Edsger", "Margaret"])]
rows = ", ".join(f"({i + 1}, '{name}', 'Oslo', {30 + i})" for i, name in enumerate(names))
early.append(("insert-rows", [f"INSERT INTO people VALUES {rows}", "INSERT INTO pets VALUES (1)", "INSERT INTO people VALUES (4, 'Eve')", "INSERT INTO people VALUES (5, 'Bo', 'Oslo' 30)"]))
early.append(("select-every-row", ["SELECT * FROM people", "SELECT * FROM peeple"]))
early.append(("read-commands", commands))  # last: its .exit stops sql
run(early)
later = []
later.append(("pick-the-columns", [".read people.sql", f"SELECT {pick(['name, age', 'city, name', 'age, id, name'])} FROM people", ".read " + pick(["missing.sql", "peeple.sql"]), "SELECT phone FROM people"]))
W = "SELECT name FROM people WHERE"
age, place, id = pick([30, 40, 50]), pick(["London", "Kyiv", "Helsinki"]), pick([2, 3, 4])
later.append(("filter-with-where", [f"{W} age > {age}", f"SELECT name, age FROM people WHERE city = '{place}'", f"{W} age 30"]))
later.append(("and-and-or", [f"{W} city = '{place}' AND age > {age} OR id = {id}", f"{W} id = 1 OR id = {id} AND age > 100"]))
later.append(("order-and-limit", [f"SELECT name, age FROM people ORDER BY age{pick([' DESC', ''])} LIMIT {pick([2, 3])}", f"{W} age < 40 ORDER BY name", "SELECT name FROM people LIMIT 'all'"]))
later.append(("update-rows", [f"UPDATE people SET age = {pick([50, 60, 70])} WHERE id = {id}", "UPDATE people SET city = 'Oslo' WHERE age > 1000", "UPDATE people SET phone = 1", "SELECT * FROM people"]))
later.append(("delete-rows", [f"DELETE FROM people WHERE age > {pick([55, 65, 80])}", "SELECT name, age FROM people", "DELETE people"]))
later.append(("check-the-types", ["INSERT INTO people VALUES ('six', 'Eve', 'Oslo', 30)", "INSERT INTO people VALUES (6, 'Eve', 'Oslo', '30')", "UPDATE people SET name = 7", f"{W} age > '{age}'", "CREATE TABLE t (a FLOAT)"]))
later.append(("an-index", ["CREATE INDEX ON people (city)", "CREATE INDEX ON people (town)", "CREATE INDEX ON folks (city)", f"{W} city = '{place}'"]))
E = "EXPLAIN SELECT * FROM people WHERE"
changes = [f"INSERT INTO people VALUES (6, 'Eve', '{place}', 30)", f"UPDATE people SET city = '{place}' WHERE id = 1", "DELETE FROM people WHERE id = 5"]
later.append(("use-the-index", [f"{E} city = '{place}'", f"{E} age = {age} AND city = '{place}'", f"{E} age = {age}", *changes, f"SELECT id, name FROM people WHERE city = '{place}'"]))
run(later, files=["people.sql"])
dir = folder()
WAL = os.path.join(dir, "data.wal")
note = pick(["buy milk", "call Ada", "fix bug"])
one("a-log-on-disk", ["CREATE TABLE notes (id INT, text TEXT)", f"INSERT INTO notes VALUES (1, '{note}')"], dir=dir, quiet=True)
lines_of("a-log-on-disk", WAL)
second = [("a-log-on-disk", ["SELECT * FROM notes"])]  # sql starts again: it reads the log back
second.append(("a-checkpoint", [f"INSERT INTO notes VALUES (2, '{pick(['walk', 'rest'])}')", "CHECKPOINT"]))
run(second, dir=dir, head="a-log-on-disk")
DB = os.path.join(dir, "data.db")
lines = open(DB, "rb").read().count(b"\n") if size(DB) else 0
said.append(("a-checkpoint", f"data.db has {lines or 'no'} lines, data.wal " + (f"{size(WAL)} bytes" if size(WAL) else "is empty")))
third = [("a-checkpoint", ["SELECT * FROM notes"])]  # sql starts again: it reads data.db back
before = size(WAL)
word = pick(["draft", "maybe", "later"])
third.append(("transactions", ["BEGIN", f"UPDATE notes SET text = '{word}' WHERE id = 1", "ROLLBACK", "SELECT text FROM notes WHERE id = 1", "BEGIN", f"UPDATE notes SET text = '{word}' WHERE id = 2", "COMMIT", "COMMIT"]))
third.append(("survive-a-crash", ["BEGIN", "DELETE FROM notes"]))
run(third, dir=dir)
lines_of("transactions", WAL, before)
whole = size(WAL)
with open(WAL, "ab") as f:
    f.write('["delete","notes",1]\n["delete","notes",2]'[: pick([25, 30, 35])].encode())
said.append(("survive-a-crash", "the check added to data.wal what a crash in a COMMIT leaves: a change, part of another, no commit"))
one("survive-a-crash", ["SELECT * FROM notes", f"INSERT INTO notes VALUES (4, '{note}')"], dir=dir, quiet=True)
lines_of("survive-a-crash", WAL, whole)
J = "FROM people JOIN pets ON people.id = pets.owner"
joins = [("name-the-table", [f"SELECT people.name, age FROM people WHERE people.id {pick(['< 3', '> 3', '= 2'])}", "SELECT people.name, pets.name FROM people"])]
joins.append(("join-two-tables", [f"SELECT people.name, pets.name {J}", "SELECT * FROM pets JOIN people ON owner = id WHERE " + pick(["owner > 1", "pets.name != 'Rex'", "id = 1"])]))
joins.append(("explain-a-join", [f"EXPLAIN SELECT * {J}", "SELECT people.name, pets.name FROM people JOIN pets ON id > owner WHERE people.id " + pick(["< 3", "= 3", "= 4"])]))
joins.append(("a-hash-join", [f"EXPLAIN SELECT * {J}", "EXPLAIN SELECT * FROM people JOIN pets ON " + pick(["id > owner", "id < owner", "pets.owner = 'x'"]), f"SELECT people.name, pets.name {J}"]))
LEFT = "FROM people LEFT JOIN pets ON id = owner"
joins.append(("a-left-join", [f"SELECT people.name, pets.name {LEFT} WHERE people.id < 4", f"SELECT people.name {LEFT} WHERE pets.name != '{pick(['Rex', 'Tom', 'Kit'])}'"]))
run(joins, setup=[".read people.sql", ".read pets.sql"], files=["people.sql", "pets.sql"])
shutil.rmtree(root, ignore_errors=True)

# This step's lines, then the others folded into one line with a fingerprint; --all prints every line.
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
