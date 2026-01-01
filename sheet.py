# sheet: a spreadsheet engine, written from nothing, with no library.
# You type a command, such as set B1 =A1*2, and it answers. Start it with: python sheet.py
import math
import re
import sys
from pathlib import Path

# Read and write UTF-8 with plain line ends on every system, Windows too.
sys.stdin.reconfigure(encoding="utf-8")
sys.stdout.reconfigure(encoding="utf-8", newline="\n")

# The commands sheet knows, as help shows them.
HELP = [
    "set <cell> <input>  a number, a text or a =formula",
    "get <cell>          what the cell holds",
    "show                the grid",
    "tokens <formula>    the tokens of a formula",
    "tree <formula>      the tree of a formula",
    "deps <cell>         what it reads, and what reads it",
    "copy <from> <to>    copy a cell: its references move",
    "save <file>         write the cells to a file",
    "load <file>         read them back",
    "insert row <n>      or insert column <letters>",
    "delete row <n>      or delete column <letters>",
    "help                this list",
    "exit                stop sheet",
]

# An input sheet does not take: it says why and goes on.
class Refused(Exception):
    pass

# An error value, such as #DIV/0: a formula that meets one stops with it.
class Err(Exception):
    pass

# Every cell that holds something, under its address: a dict of its input and more.
cells = {}
# The dependency graph: for each cell, the formula cells that read it (a dict's keys).
read_by = {}

def count(n, what):
    return f"{n} {what}{'' if n == 1 else 's'}"

# A cell's place, [column, row], from its address. Letters count like digits: Z is 26, AA is 27.
def place(address):
    m = re.fullmatch(r"\$?([A-Z]{1,3})\$?([1-9][0-9]{0,5})", address)
    if not m:
        return None
    column = 0
    for letter in m[1]:
        column = column * 26 + ord(letter) - 64
    return [column, int(m[2])]

# A cell as typed, in capitals and with no $: a1 and $A$1 are A1.
def cell_of(word=None):
    if not place((word or "").upper()):
        raise Refused(f"{word or 'nothing'} is not a cell, such as A1 or AA10")
    return word.upper().replace("$", "")

# Addresses in the grid's order: row by row, left to right.
def in_order(keys):
    return sorted(keys, key=lambda key: place(key)[::-1])

# 7 or -2.5 is a number (15 digits at most before the point); any other input is text.
def value_of(text):
    return float(text) if re.fullmatch(r"-?[0-9]{1,15}(\.[0-9]+)?", text) else text

# A value as shown: a whole number as it is, any other at 4 decimals, a half rounded away from zero.
def show(value):
    if isinstance(value, (str, Err)):
        return str(value)
    whole = math.floor(abs(value))
    part = math.floor((abs(value) - whole) * 10000 + 0.5)  # the 4 decimals, as a whole number
    if part == 10000:
        whole, part = whole + 1, 0
    sign = "-" if value < 0 and whole + part > 0 else ""
    return sign + str(whole) + ("." + str(part).rjust(4, "0").rstrip("0") if part else "")

# The tokenizer: numbers, cells such as $B$2, names such as SUM, and symbols.
def tokenize(formula):
    tokens = []
    pieces = r"([0-9]{1,15}(?:\.[0-9]+)?|\$?[A-Z]+\$?[0-9]+|[A-Z]+|#REF|<=|>=|<>|[-+*/(),:=<>])|(\S)"
    for m in re.finditer(pieces, formula.upper()):
        if m[2]:
            raise Refused(f"a formula can not hold {m[2]}")
        tokens.append(m[1])
    if len(tokens) > 200:
        raise Refused("a formula holds 200 tokens at most")
    return tokens

# The parser makes a tree of lists, with a level for each kind of operator, the loosest first.
LEVELS = [["=", "<>", "<=", ">=", "<", ">"], ["+", "-"], ["*", "/"]]  # a comparison gives 1 or 0

# It takes the tokens from the front of the list.
def parse(tokens):
    def expect(symbol):
        token = tokens.pop(0) if tokens else "the end"
        if token != symbol:
            raise Refused(f"expected {symbol} but found {token}")
    def level(n):
        if n == len(LEVELS):
            return atom()
        tree = level(n + 1)
        while tokens and tokens[0] in LEVELS[n]:
            tree = [tokens.pop(0), tree, level(n + 1)]
        return tree

    def atom():
        token = tokens.pop(0) if tokens else "the end"
        if re.match(r"[0-9]", token):
            return ["num", float(token)]
        if token == "-":
            return ["neg", atom()]
        if re.search(r"[0-9]$", token) and tokens[:1] == [":"]:
            tokens.pop(0)
            return ["range", cell_of(token), cell_of(tokens.pop(0) if tokens else None)]
        if re.search(r"[0-9]$", token):
            return ["cell", cell_of(token)]
        if re.fullmatch(r"[A-Z]+", token) and tokens[:1] != ["("]:
            return ["name", token]
        if re.fullmatch(r"[A-Z]+", token):
            tree = ["call", token]  # a function and its arguments: SUM(A1, 7)
            expect("(")
            if tokens[:1] != [")"]:
                tree.append(level(0))
            while tokens[:1] == [","]:
                tokens.pop(0)
                tree.append(level(0))
            expect(")")
            return tree
        if token == "#REF":
            return ["error", token]
        if token != "(":
            raise Refused(f"expected a value but found {token}")
        tree = level(0)
        expect(")")
        return tree
    tree = level(0)
    if tokens:
        raise Refused(f"unexpected {tokens[0]} after the formula")
    return tree

# A tree as text, each operator first: (+ 1 (* 2 3)).
def shape(tree):
    return show(tree[1]) if tree[0] == "num" else "(" + " ".join(shape(x) if isinstance(x, list) else x for x in tree) + ")"

# Work out a tree's number. An error is raised, and stops it.
def evaluate(tree):
    kind, a, b = (tree + [None, None])[:3]
    if kind == "num":
        return a
    if kind == "neg":
        return -evaluate(a)
    if kind == "cell":
        return number_in(a)
    if kind == "call":
        return call(a, tree[2:])
    if kind == "name":
        raise Err("#NAME")
    if kind == "range":
        raise Err("#VALUE")  # a range is for a function, such as SUM(A1:A3)
    if kind == "error":
        raise Err(a)
    x, y = evaluate(a), evaluate(b)
    compared = {"=": x == y, "<>": x != y, "<": x < y, ">": x > y, "<=": x <= y, ">=": x >= y}.get(kind)
    if compared is not None:
        return float(compared)
    if kind == "/" and y == 0:
        raise Err("#DIV/0")
    return x + y if kind == "+" else x - y if kind == "-" else x * y if kind == "*" else x / y

# A formula's value: its number, or its error. A number too big to keep every digit is #NUM.
def compute(tree):
    try:
        n = evaluate(tree)
    except Err as error:
        return error
    return n if math.isfinite(n) and abs(n) < 1e15 else Err("#NUM")

# A cell's number for a formula: empty is 0, a text is #VALUE, an error goes on.
def number_in(key):
    v = value(key)
    if isinstance(v, Err):
        raise v
    if isinstance(v, str):
        raise Err("#VALUE")
    return 0.0 if v is None else v

# The cells of a range such as A1:B3, row by row: 10000 at most.
def area(start, end):
    (c1, r1), (c2, r2) = place(start), place(end)
    if (abs(c1 - c2) + 1) * (abs(r1 - r2) + 1) > 10000:
        raise Refused("a range holds 10000 cells at most")
    rows, columns = range(min(r1, r2), max(r1, r2) + 1), range(min(c1, c2), max(c1, c2) + 1)
    return [letters(c) + str(r) for r in rows for c in columns]

FUNCTIONS = ["SUM", "MIN", "MAX", "AVERAGE", "COUNT", "IF"]

# A function's number, from its arguments.
# In a range, empty cells and texts are left out.
def call(name, args):
    if name not in FUNCTIONS:
        raise Err("#NAME")
    if name == "IF" and len(args) != 3:
        raise Err("#VALUE")
    if name == "IF":  # only the one it picks is worked out
        return evaluate(args[1]) if evaluate(args[0]) != 0 else evaluate(args[2])
    numbers = []
    for arg in args:
        if arg[0] != "range":
            numbers.append(evaluate(arg))
            continue
        for key in area(arg[1], arg[2]):
            v = value(key)
            if isinstance(v, Err):
                raise v
            if isinstance(v, float):
                numbers.append(v)
    total = 0.0
    for n in numbers:  # one at a time, from the first, in both languages: sum() adds in another way
        total += n
    if name == "SUM":
        return total
    if name == "COUNT":
        return float(len(numbers))
    if name == "AVERAGE" and not numbers:
        raise Err("#DIV/0")
    if name == "AVERAGE":
        return total / len(numbers)
    if not numbers:
        return 0.0
    return min(numbers) if name == "MIN" else max(numbers)

# The cells a tree reads, each once.
def reads_of(tree):
    if tree[0] == "cell":
        return [tree[1]]
    if tree[0] == "range":
        return area(tree[1], tree[2])
    return list(dict.fromkeys(key for part in tree if isinstance(part, list) for key in reads_of(part)))

# Add a cell's reads to the graph (on), or take them away (off).
def link(key, on):
    for read in cells[key]["reads"] if key in cells else []:
        by = read_by.setdefault(read, {})
        if on:
            by[key] = True
        else:
            by.pop(key, None)

CYCLE = Err("#CYCLE")  # the value of every cell on a cycle, or reading one

# Recalculate the cells a change reaches, each after the cells it reads: Kahn's topological order.
def recalculate(start):
    reach, seen = list(dict.fromkeys(start)), set(start)  # seen: the same cells, to ask quickly if one is in
    for key in reach:  # the list grows as the loop goes
        reach += [by for by in read_by.get(key, {}) if by not in seen]
        seen.update(reach)
    # For each cell, how many of the cells it reads are not worked out yet.
    waiting = {key: len([read for read in cells[key]["reads"] if read in seen]) if key in cells else 0 for key in reach}
    ready = in_order([key for key in reach if waiting[key] == 0])
    done = []
    for key in ready:
        if key in cells and cells[key]["tree"]:
            # A cell that reads a #CYCLE is #CYCLE too, so its value never hangs on the order cells were set in.
            cycle = any(read in cells and cells[read]["value"] is CYCLE for read in cells[key]["reads"])
            cells[key]["value"] = CYCLE if cycle else compute(cells[key]["tree"])
            done.append(key)
        for by in in_order(read_by.get(key, {})):
            waiting[by] -= 1
            if waiting[by] == 0:
                ready.append(by)
    lines = [f"recalculated {count(len(done), 'cell')}: {' '.join(done)}"] if done else []
    # A cell still waiting is on a cycle, or reads one: #CYCLE.
    left = in_order([key for key in reach if waiting[key] > 0])
    if not left:
        return lines
    for key in left:
        cells[key]["value"] = CYCLE
    # Walk along cells that wait until one comes again: that is a cycle.
    path = [left[0]]
    while path[-1] not in path[:-1]:
        path.append(next(read for read in cells[path[-1]]["reads"] if waiting.get(read, 0) > 0))
    return lines + [f"cycle: {' -> '.join(path[path.index(path[-1]):])}"]

# A cell's value, or None when it is empty.
def value(key):
    cell = cells.get(key)
    if cell and cell["tree"] and cell["value"] is None:
        cell["value"] = compute(cell["tree"])
    return cell["value"] if cell else None

# A cell as get says it.
def line(key):
    cell = cells.get(key)
    column, row = place(key)
    if not cell:
        return f"{key} is empty: column {column}, row {row}"
    return f"{key} = {show(value(key))}" + (f", from {cell['input']}" if cell["tree"] else "")

# Put an input in a cell, and say what the cell holds now.
def put(key, text):
    store(key, text)
    lines = recalculate([key])
    return "\n".join([line(key)] + lines)

# Keep an input in a cell, its tree and its reads. A bad formula is refused first.
def store(key, text):
    tokens = tokenize(text[1:]) if text.startswith("=") else None
    if tokens is not None:
        text = "=" + "".join(tokens)  # written the one way sheet keeps it: =A1*2
    tree = parse(tokens) if tokens is not None else None
    reads = reads_of(tree) if tree else []
    link(key, False)
    cells[key] = {"input": text, "value": None if tree else value_of(text), "tree": tree, "reads": reads}
    link(key, True)

# The letters of a column: 1 is A, 26 is Z, 27 is AA.
def letters(column):
    text = ""
    while column > 0:
        column, digit = divmod(column - 1, 26)
        text = chr(65 + digit) + text
    return text

# The grid as a text table of the rows and columns in use. Numbers go right, texts left.
def grid():
    if not cells:
        return "the sheet is empty"
    columns = sorted({place(key)[0] for key in cells})
    rows = sorted({place(key)[1] for key in cells})

    def text(c, r):
        return show(value(letters(c) + str(r))) if letters(c) + str(r) in cells else ""

    widths = [max([len(letters(c))] + [len(text(c, r)) for r in rows]) for c in columns]
    label = len(str(rows[-1]))
    lines = [" " * label + "".join("  " + letters(c).rjust(widths[i]) for i, c in enumerate(columns))]
    for r in rows:
        cut = [text(c, r).ljust(widths[i]) if isinstance(value(letters(c) + str(r)), str) else text(c, r).rjust(widths[i]) for i, c in enumerate(columns)]
        lines.append(str(r).rjust(label) + "".join("  " + each for each in cut))
    return "\n".join(line.rstrip() for line in lines)

# Rewrite each reference, a cell or a range from a to b, with change.
def rewrite(text, change):
    if not text.startswith("="):
        return text
    return re.sub(r"(\$?[A-Z]+\$?[0-9]+)(?::(\$?[A-Z]+\$?[0-9]+))?", lambda m: change(m[1], m[2] or m[1]), text)

# A reference at a new place, its $ kept; #REF when off the sheet.
def moved(cell, column, row):
    return "#REF" if column < 1 or row < 1 else re.sub(r"[A-Z]+(\$?)[0-9]+", rf"{letters(column)}\g<1>{row}", cell)
def both(a, b):  # a range from its two new ends: when one is gone, it is gone
    return "#REF" if "#REF" in (a, b) else a if a == b else f"{a}:{b}"

# Copy a cell. A reference moves as far as the copy does, except a part with $.
def copy(start, to):
    if start not in cells:
        raise Refused(f"{start} is empty")
    (c1, r1), (c2, r2) = place(start), place(to)

    def shift(a):
        c, r = place(a)
        return moved(a, c if a.startswith("$") else c + c2 - c1, r if re.search(r"[A-Z]\$", a) else r + r2 - r1)
    return put(to, rewrite(cells[start]["input"], lambda a, b: both(shift(a), shift(b))))

# Write each cell to a file: its address, a space, and what was typed.
def save(file):
    if not cells:
        raise Refused("the sheet is empty")
    keys = in_order(cells)
    text = "".join(f"{key} {cells[key]['input']}\n" for key in keys)
    on_file(file, lambda: Path(file).write_text(text, encoding="utf-8", newline="\n"))
    return f"saved {count(len(keys), 'cell')} to {file}"

# Run a file action: a file that can not be written or read is refused, not a crash.
def on_file(file, action):
    try:
        return action()
    except (OSError, UnicodeError):
        raise Refused(f"can not use the file {file}") from None

# Read the cells back from a file, in place of the sheet.
def load(file):
    if not Path(file).exists():
        raise Refused(f"there is no file {file}")
    content = on_file(file, lambda: Path(file).read_bytes().decode("utf-8-sig"))
    inputs = {}
    for text in re.split(r"\r?\n", content):
        key, *words = text.split(" ")
        if text.strip():
            inputs[cell_of(key)] = " ".join(words)
    if not inputs:
        raise Refused(f"{file} holds no cells")
    return "\n".join([f"loaded {count(len(inputs), 'cell')} from {file}"] + fill(inputs))

# Put these inputs in place of every cell, and recalculate them all. A bad formula is refused first.
def fill(inputs):
    [reads_of(parse(tokenize(text[1:]))) for text in inputs.values() if text.startswith("=")]
    cells.clear()
    read_by.clear()
    for key, text in inputs.items():
        store(key, text)
    return recalculate(list(cells))

# Insert (by 1) or delete (by -1) row or column n (axis 1 or 0): the cells after it move, and references too.
def move(axis, n, by):
    # A reference from a to b, as a range (a cell is a range of one): its low end moves when after n, its high end
    # when at n or after. So a range grows or shrinks, and is gone when all of it is deleted.
    def change(a, b):
        pa, pb = place(a), place(b)
        low, high = (pa, pb) if pa[axis] <= pb[axis] else (pb, pa)
        if low[axis] > n or (by > 0 and low[axis] == n):
            low[axis] += by
        if high[axis] >= n:
            high[axis] += by
        return "#REF" if low[axis] > high[axis] else both(moved(a, pa[0], pa[1]), moved(b, pb[0], pb[1]))

    lines = [f"{'inserted' if by > 0 else 'deleted'} {f'row {n}' if axis else f'column {letters(n)}'}"]
    inputs = {}
    for key in in_order(cells):
        p = place(key)
        if by < 0 and p[axis] == n:
            continue  # a cell of the deleted row goes
        if p[axis] > n or (by > 0 and p[axis] == n):
            p[axis] += by
        to = cell_of(letters(p[0]) + str(p[1]))  # refused when it would go past the sheet's last row
        text = rewrite(cells[key]["input"], change)
        if text != cells[key]["input"]:
            lines.append(f"{key} {cells[key]['input']} is now {to} {text}")
        inputs[to] = text
    return "\n".join(lines + fill(inputs))

# Run one command and give back the answer.
def run(words):
    name, first, rest = words[0], (words[1:2] or [None])[0], words[2:]
    if name == "set" and not rest:
        return "usage: set <cell> <input>, such as set A1 5"
    if name == "set":
        return put(cell_of(first), " ".join(rest))
    if name == "get":
        return line(cell_of(first))
    if name == "show":
        return grid()
    formula = re.sub(r"^=", "", " ".join(words[1:]))  # the formula after the command, with no =
    if name == "tokens" and not first:
        return "usage: tokens <formula>, such as tokens =1+2*3"
    if name == "tokens":
        return " ".join(f"[{token}]" for token in tokenize(formula))
    if name == "tree":
        return shape(parse(tokenize(formula)))
    if name == "deps":
        key = cell_of(first)
        reads = " ".join(in_order(cells[key]["reads"] if key in cells else [])) or "nothing"
        return f"{key} reads: {reads}\n{key} is read by: {' '.join(in_order(read_by.get(key, {}))) or 'nothing'}"
    if name == "copy":
        return copy(cell_of(first), cell_of(rest[0] if rest else None))
    if name == "save" and not first:
        return "usage: save <file>, such as save book.sheet"
    if name == "save":
        return save(first)
    if name == "load" and not first:
        return "usage: load <file>, such as load book.sheet"
    if name == "load":
        return load(first)
    if name in ("insert", "delete") and first in ("row", "column"):
        word = rest[0].upper() if len(rest) == 1 else ""
        at = place("A" + word if first == "row" else word + "1") if re.fullmatch(r"[0-9]+|[A-Z]+", word) else None
        if not at:
            return f"usage: {name} row <n> or {name} column <letters>, such as {name} column B"
        return move(1, at[1], 1 if name == "insert" else -1) if first == "row" else move(0, at[0], 1 if name == "insert" else -1)
    if name == "help":
        return "\n".join(HELP)
    return f"unknown command: {name}. Type help for the list."

print("sheet: ready. Type help for the commands.")
while True:
    try:
        # The prompt sheet> shows only at a terminal, not when a program sends the commands.
        typed = input("sheet> " if sys.stdin.isatty() else "")
    except EOFError:  # the input has ended
        break
    words = typed.split()
    if words[:1] == ["exit"]:
        break
    try:
        if words:
            print(run(words))
    except Refused as error:
        print(f"error: {error}")
