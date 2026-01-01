# sql: a small SQL database, written from nothing, with no library.
# You type a statement, such as SELECT * FROM people, and it answers. Start it with: python sql.py
import json
import copy
from functools import cmp_to_key
import os
from pathlib import Path
import re
import sys

# Read and write UTF-8 with plain line ends on every system, Windows too.
sys.stdin.reconfigure(encoding="utf-8")
sys.stdout.reconfigure(encoding="utf-8", newline="\n")

# What sql knows, as .help shows it.
HELP = [
    "CREATE TABLE t (a INT, b TEXT)",
    "INSERT INTO t VALUES (1, 'x')",
    "SELECT a, b FROM t",
    "  ... t JOIN u ON t.a = u.b, LEFT JOIN",
    "  ... WHERE a > 1 AND b != 'x' OR a = 7",
    "  ... ORDER BY a DESC LIMIT 5",
    "UPDATE t SET b = 'z' WHERE ...",
    "DELETE FROM t WHERE ...",
    "CREATE INDEX ON t (a)",
    "EXPLAIN SELECT ...",
    "CHECKPOINT",
    "BEGIN, COMMIT, ROLLBACK",
    ".tokens <statement>  .help  .exit",
    ".read people.sql",
]

# The tables, by name. Each one is a dict, made by apply below.
tables = {}

# An error in what was typed: sql says it and goes on. Any other error is a bug, and it stops sql.
class SqlError(Exception):
    pass
def fail(message):
    raise SqlError(message)
def count(n, what):
    return f"no {what}s" if n == 0 else f"1 {what}" if n == 1 else f"{n} {what}s"
# The tokenizer cuts a statement into numbers, 'texts', words and symbols: (kind, value) each.
TOKEN = re.compile(r"(-?[0-9]+)|'((?:[^']|'')*)'|([A-Za-z_][A-Za-z0-9_.]*)|(<=|>=|!=|[=<>(),*;])|(\S)")
KINDS = (None, "number", "text", "word", "symbol", "other")  # the kind of each group of TOKEN
def tokenize(sql):
    tokens = []
    for m in TOKEN.finditer(sql):
        kind, value = KINDS[m.lastindex], m[m.lastindex]  # lastindex: the group that matched
        if kind == "other" and value == "'":
            fail(f"the text at character {m.start() + 1} has no closing '")
        if kind == "other":
            fail(f"unexpected character {value} at character {m.start() + 1}")
        if kind == "number" and abs(int(value)) > 2**53 - 1:
            fail(f"the number at character {m.start() + 1} is too big")
        tokens.append((kind, int(value) if kind == "number" else value.replace("''", "'") if kind == "text" else value.lower() if kind == "word" else value))
    return tokens
def shown(t):
    return "the end" if t is None else f"'{t[1]}'" if t[0] == "text" else str(t[1])

# The parser reads the tokens from left to right. at is the next one.
tokens = []
at = 0
def peek():
    return tokens[at] if at < len(tokens) else None
# take and token step past the next token when it is what they want, and give its value.
def take(*words):
    if peek() and peek()[0] in ("word", "symbol") and peek()[1] in words:
        return token(["word", "symbol"], "")
def token(kinds, what):
    global at
    if not peek() or peek()[0] not in kinds:
        fail(f"expected {what} but found {shown(peek())}")
    at += 1
    return tokens[at - 1][1]
def name():
    return token(["word"], "a name")
def literal():
    return token(["number", "text"], "a value, such as 7 or 'Ada',")
def expect(word):
    if not take(word):
        fail(f"expected {word.upper()} but found {shown(peek())}")
def done():
    take(";")
    if peek():
        fail(f"unexpected {shown(peek())} after the statement")
def table(name):
    return tables[name] if name in tables else fail(f"no such table: {name}")
def column(t, name):
    return t["columns"].index(name) if name in t["columns"] else fail(f"no such column: {name}")

# A condition is a tree: ("or", a, b), ("and", a, b), or ("<", left, right) of columns and values.
def or_():
    e = and_()
    while take("or"):
        e = ("or", e, and_())
    return e
def and_():
    e = compare()
    while take("and"):
        e = ("and", e, compare())
    return e
def compare():
    left = operand()
    op = take("=", "!=", "<", "<=", ">", ">=") or fail(f"expected =, !=, <, <=, > or >= but found {shown(peek())}")
    return (op, left, operand())
def operand():
    return ("column", name()) if peek() and peek()[0] == "word" else ("value", literal())
# A row as a query sees it is a dict: each column's name and its value.
def lookup(row, name):
    return row[name] if name in row else fail(f"no such column: {name}")
def truth(e, row):
    op, a, b = e
    if op == "and":
        return truth(a, row) and truth(b, row)
    if op == "or":
        return truth(a, row) or truth(b, row)
    x = lookup(row, a[1]) if a[0] == "column" else a[1]
    y = lookup(row, b[1]) if b[0] == "column" else b[1]
    if x is None or y is None:
        return False  # NULL matches nothing, not even NULL
    if type(x) is not type(y):
        fail(f"can not compare {show(x)} with {show(y)}")
    return x == y if op == "=" else x != y if op == "!=" else x < y if op == "<" else x <= y if op == "<=" else x > y if op == ">" else x >= y
# Whether x sorts before y (-1), with it (0) or after it (1). NULL sorts first.
def order(x, y):
    return 0 if x == y else -1 if x is None or (y is not None and x < y) else 1
def row_of(t, values):
    return dict(zip(t["columns"], values))
def check(t, i, v):
    kind = "INT" if isinstance(v, int) else "TEXT"
    if kind != t["types"][i]:
        fail(f"column {t['columns'][i]} is {t['types'][i]}, but {show(v)} is {kind}")

# Every change is a record, such as ["insert", "people", 1, [1, "Ada"]], made by apply.
def apply(change):
    op, name, a, b = (change + [None, None])[:4]
    if op == "create":
        if name not in tables:
            tables[name] = {"columns": a, "types": b, "rows": {}, "next": 1, "indexes": {}}
        return
    t = table(name)
    if op == "index":
        t["indexes"][a] = {}  # a new index starts with every row the table has
        for i in t["rows"]:
            index(t, i, True)
        return
    index(t, a, False)
    if op == "delete":
        t["rows"].pop(a, None)
    else:
        t["rows"][a] = b
    t["next"] = max(t["next"], a + 1)
    index(t, a, True)
# Take a row out of each index of its table, or put it in.
def index(t, i, put):
    for name, idx in t["indexes"].items() if i in t["rows"] else []:
        ids = idx.setdefault(t["rows"][i][t["columns"].index(name)], set())
        ids.add(i) if put else ids.discard(i)

# The log: each change goes to the end of data.wal before sql answers.
pending = []  # the changes not yet in the log
saved = None  # the tables as they were at BEGIN, while a transaction is open
def write(change):
    apply(change)
    pending.append(change)
def save(file, records, mode):
    with open(file, mode) as f:
        f.write("".join(json.dumps(r, ensure_ascii=False, separators=(",", ":")) + "\n" for r in records).encode())
        f.flush()
        os.fsync(f.fileno())  # wait until the disk has it
def commit():
    global pending
    if pending:
        save("data.wal", pending + [["commit"]], "ab")
    pending = []
# Read a log back: apply each transaction that reached its commit record, and no other.
def replay(file):
    log = Path(file).read_bytes() if os.path.exists(file) else b""
    start = 0
    good = 0  # where the last commit record ends
    changes = []
    while log.find(b"\n", start) >= 0:
        end = log.find(b"\n", start)
        record = json.loads(log[start:end].decode())
        start = end + 1
        if record[0] != "commit":
            changes.append(record)
            continue
        for change in changes:
            apply(change)
        changes = []
        good = start
    if good == len(log):
        return
    os.truncate(file, good)  # cut off what never committed
    print(f"sql: dropped a transaction that never committed, from {file}")
# Write every table to data.db, then empty the log: data.db holds its changes.
def checkpoint():
    if saved is not None:
        fail("COMMIT or ROLLBACK first")
    records = []
    for name, t in tables.items():
        records.append(["create", name, t["columns"], t["types"]])
        records += [["insert", name, i, values] for i, values in t["rows"].items()]
        records += [["index", name, c] for c in t["indexes"]]
    save("data.db.new", records + [["commit"]], "wb")
    os.replace("data.db.new", "data.db")  # a rename is all or nothing, even in a crash
    save("data.wal", [], "wb")
    return f"wrote {count(len(records), 'record')} to data.db, and emptied data.wal"
def create_table():
    n = name()
    columns, types = [], []
    expect("(")
    while not columns or take(","):
        columns.append(name())
        types.append(name().upper())
        if types[-1] not in ("INT", "TEXT"):
            fail(f"unknown type {types[-1]}: use INT or TEXT")
    expect(")")
    done()
    if n in tables:
        fail(f"table {n} already exists")
    write(["create", n, columns, types])
    return f"created table {n} with {count(len(columns), 'column')}"
def insert():
    expect("into")
    n = name()
    t = table(n)
    rows = []
    expect("values")
    while not rows or take(","):
        values = []
        expect("(")
        while not values or take(","):
            values.append(literal())
        expect(")")
        if len(values) != len(t["columns"]):
            fail(f"{n} has {count(len(t['columns']), 'column')}, but a row has {count(len(values), 'value')}")
        for i, v in enumerate(values):
            check(t, i, v)
        rows.append(values)
    done()
    for values in rows:
        write(["insert", n, t["next"], values])
    return f"inserted {count(len(rows), 'row')}"
# The ids of the rows that match the WHERE, in the table's order.
def matching(t, where):
    return [i for i, values in t["rows"].items() if where is None or truth(where, row_of(t, values))]
def update():
    n = name()
    t = table(n)
    sets = {}
    expect("set")
    while not sets or take(","):
        i = column(t, name())
        expect("=")
        sets[i] = literal()
        check(t, i, sets[i])
    where = or_() if take("where") else None
    done()
    ids = matching(t, where)
    for i in ids:
        write(["update", n, i, [sets.get(c, v) for c, v in enumerate(t["rows"][i])]])
    return f"updated {count(len(ids), 'row')}"
def remove():
    expect("from")
    n = name()
    t = table(n)
    where = or_() if take("where") else None
    done()
    ids = matching(t, where)
    for i in ids:
        write(["delete", n, i])
    return f"deleted {count(len(ids), 'row')}"
def create_index():
    expect("on")
    n = name()
    expect("(")
    c = name()
    expect(")")
    done()
    column(table(n), c)
    write(["index", n, c])
    return f"created an index on {n} ({c})"

# A SELECT, read into its parts: a dict.
def query():
    items = []
    if not take("*"):
        while not items or take(","):
            items.append(name())
    expect("from")
    q = {"items": items, "from": name(), "where": None, "order": None, "desc": False, "limit": None}
    left = take("left") is not None
    if left:
        expect("join")
    if left or take("join"):
        other = name()
        expect("on")
        q["join"] = {"table": other, "on": compare(), "left": left}
    if take("where"):
        q["where"] = or_()
    if take("order"):
        expect("by")
        q["order"] = name()
        q["desc"] = take("desc", "asc") == "desc"
    if take("limit"):
        n = literal()
        q["limit"] = n if isinstance(n, int) and n >= 0 else fail(f"LIMIT needs a whole number, not {show(n)}")
    done()
    return q
# The plan: which rows to read. An index gives them when WHERE asks for one value of its column.
def plan(q):
    t = table(q["from"])
    use = q["where"] and usable(q["where"], t)
    if not use:
        return f"SCAN {q['from']}", list(t["rows"])
    ids = sorted(t["indexes"][use[0]].get(use[1], []))
    return f"SEARCH {q['from']} USING INDEX ON {use[0]} ({use[0]} = {show(use[1])})", ids
# An indexed column = a value of its type, at the top of WHERE or inside an AND.
def usable(e, t):
    if e[0] == "and":
        return usable(e[1], t) or usable(e[2], t)
    if e[0] != "=" or e[1][0] != "column" or e[2][0] != "value" or e[1][1] not in t["indexes"]:
        return None
    if isinstance(e[2][1], int) == (t["types"][t["columns"].index(e[1][1])] == "INT"):
        return e[1][1], e[2][1]
    return None  # a value of another type: WHERE says why
# A row with each column's name twice: name, and table.name.
def named(n, values):
    return {k: v for c, v in zip(table(n)["columns"], values) for k in (c, f"{n}.{c}")}
# For ON a = b, with b written table.name of the joined table and both of one type: the two columns.
def pair(q):
    op, a, b = q["join"]["on"]
    def type_of(n, side):
        found = [i for i, c in enumerate(table(n)["columns"]) if side[0] == "column" and side[1] in (c, f"{n}.{c}")]
        return found and table(n)["types"][found[0]]
    for x, y in ((a, b), (b, a)):
        if op == "=" and str(y[1]).startswith(q["join"]["table"] + ".") and type_of(q["from"], x) and type_of(q["from"], x) == type_of(q["join"]["table"], y):
            return x[1], y[1]
    return None
# Join each row with the rows of the other table that ON matches.
def join(q, rows):
    t = table(q["join"]["table"])
    every = [named(q["join"]["table"], values) for values in t["rows"].values()]
    outer, inner = pair(q) or (None, None)
    hash_table = {}  # each value of the inner column, and its rows
    for row in every if inner else []:
        hash_table.setdefault(row[inner], []).append(row)
    empty = named(q["join"]["table"], [None for c in t["columns"]])  # a row of NULLs, for LEFT JOIN
    out = []
    for row in rows:
        found = hash_table.get(row[outer], []) if inner else [other for other in every if truth(q["join"]["on"], {**other, **row})]
        if not found and q["join"]["left"]:
            found = [empty]
        out += [{**other, **row} for other in found]
    return out
def select(q):
    t = table(q["from"])
    rows = [named(q["from"], t["rows"][i]) for i in plan(q)[1]]
    if q.get("join"):
        rows = join(q, rows)
    if q["where"]:
        rows = [row for row in rows if truth(q["where"], row)]
    key = q["order"]
    if key:
        rows.sort(key=cmp_to_key(lambda a, b: order(lookup(a, key), lookup(b, key)) * (-1 if q["desc"] else 1)))
    if q["limit"] is not None:
        rows = rows[: q["limit"]]
    labels = t["columns"]
    if q.get("join"):
        labels = [f"{n}.{c}" for n in (q["from"], q["join"]["table"]) for c in table(n)["columns"]]
    labels = q["items"] or labels
    return grid(labels, [[lookup(row, label) for label in labels] for row in rows])
# A value is a number, a text, or None for NULL: no value at all.
def show(v):
    return "NULL" if v is None else f"'{v}'" if isinstance(v, str) else str(v)
# The rows as a plain text table, each column as wide as its widest value.
def grid(labels, rows):
    cells = [labels] + [[v if isinstance(v, str) else show(v) for v in row] for row in rows]
    widths = [max(len(row[i]) for row in cells) for i in range(len(labels))]
    lines = [" | ".join(cell.ljust(widths[i]) for i, cell in enumerate(row)).rstrip() for row in cells]
    lines.insert(1, "-+-".join("-" * width for width in widths))
    return "\n".join(lines + [f"({count(len(rows), 'row')})"])

# Run one statement, and give back the answer.
def run(sql):
    global tokens, at
    tokens, at = tokenize(sql), 0
    answer = statement()
    if saved is None:
        commit()  # outside a transaction, each statement commits on its own
    return answer
def statement():
    global tables, pending, saved
    if take("create"):
        if take("index"):
            return create_index()
        expect("table")
        return create_table()
    if take("insert"):
        return insert()
    if take("select"):
        return select(query())
    if take("explain"):
        expect("select")
        q = query()
        how, ids = plan(q)
        first = f"{how}: reads {count(len(ids), 'row')}"
        if not q.get("join"):
            return first
        n = len(table(q["join"]["table"])["rows"])
        if pair(q):
            return f"{first}\nHASH JOIN {q['join']['table']} ON {pair(q)[1]}: reads {count(n, 'row')} once"
        return f"{first}\nNESTED LOOP JOIN {q['join']['table']}: {count(n, 'row')} for each, {n * len(ids) or 'none'} in all"
    if take("update"):
        return update()
    if take("delete"):
        return remove()
    word = take("begin", "commit", "rollback", "checkpoint") or fail(f"unknown statement {shown(peek())}")
    done()
    if word == "checkpoint":
        return checkpoint()
    if word == "begin":
        if saved is not None:
            fail("a transaction is open already")
        saved = copy.deepcopy(tables)
        return "began a transaction"
    if saved is None:
        fail("no transaction is open")
    if word == "rollback":
        tables, pending = saved, []
    saved = None
    return "committed" if word == "commit" else "rolled back"

# A line that starts with a dot is a command for sql itself.
def command(line):
    if line == ".help":
        return "\n".join(HELP)
    if line.startswith(".tokens "):
        return " | ".join(f"{kind} {shown((kind, v))}" for kind, v in tokenize(line[8:]))
    if line.startswith(".read ") and not os.path.exists(line[6:]):
        fail(f"no such file: {line[6:]}")
    if line.startswith(".read "):
        return "\n".join(run(each) for each in Path(line[6:]).read_text(encoding="utf-8").split("\n") if each.strip())
    fail(f"unknown command {line.split(' ')[0]}")

replay("data.db")
replay("data.wal")
print(f"sql: ready, {count(len(tables), 'table')}. Type .help for the commands.")
while True:
    try:
        # The prompt shows only at a terminal, not when another program sends the statements.
        line = input("sql> " if sys.stdin.isatty() else "").strip()
    except EOFError:  # the input has ended
        break
    if line == ".exit":
        break
    try:
        if line:
            print(command(line) if line.startswith(".") else run(line))
    except SqlError as e:
        print(f"error: {e}")
