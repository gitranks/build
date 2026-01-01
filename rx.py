# rx: a regex engine, written from nothing, with no library and no re.
# You type match a*b aaab, and it answers where the pattern matched. Start it with: python rx.py
import sys

# Read and write UTF-8 with plain line ends on every system, Windows too.
sys.stdin.reconfigure(encoding="utf-8")
sys.stdout.reconfigure(encoding="utf-8", newline="\n")

# The commands rx knows, as help shows them.
HELP = [
    "match <pattern> <text>   match the pattern at the start of the text",
    "find <pattern> <text>    find the first match anywhere in the text",
    "steps <pattern> <text>   find, and count the steps it took",
    "groups <pattern> <text>  find, and show what each group matched",
    "tree <pattern>           show the tree the pattern is read into",
    "program <pattern>        show the program the machine runs",
    "ways <pattern>           show where the machine's ways wait at the start",
    "race <pattern> <text>    find with backtracking and with the machine",
    "help                     this list",
    "exit                     stop rx",
]

# The text. A Python string is a list of code points already: é and 😀 are one character each.
text = ""
MANY = float("inf")

class PatternError(Exception):
    pass

# A pattern read into a tree of dicts, such as {"t": "char", "c": "a"}. The parser reads it from pat[at] on.
pat, at = "", 0
group_count = 0

def parse(pattern):
    global pat, at, group_count
    pat, at, group_count = pattern, 0, 0
    node = parse_alt()
    if at < len(pat):
        raise PatternError(f"unmatched ) at {at}")
    return node

def peek(ahead=0):
    return pat[at + ahead] if at + ahead < len(pat) else ""

# Lowest first: a|b, then ab, then a*, then one piece. So ab|cd is (ab)|(cd), and ab* is a(b*).
def parse_alt():
    global at
    options = [parse_seq()]
    while peek() == "|":
        at += 1
        options.append(parse_seq())
    return options[0] if len(options) == 1 else {"t": "alt", "options": options}

def parse_seq():
    items = []
    while at < len(pat) and peek() not in ("|", ")"):
        items.append(parse_rep())
    return items[0] if len(items) == 1 else {"t": "seq", "items": items}

# x* lets x come any number of times, none too: from min to max times.
def parse_rep():
    global at
    x = parse_atom()
    c = peek()
    low, high = {"*": (0, MANY), "+": (1, MANY), "?": (0, 1)}.get(c, (-1, -1))
    if c == "{":
        low, high = parse_count()
    elif low >= 0:
        at += 1
    if low < 0:
        return x
    lazy = peek() == "?"  # x*? and the like: as few times as will do
    if lazy:
        at += 1
    return {"t": "rep", "x": x, "min": low, "max": high, "lazy": lazy}

# {3} is 3 times, {2,} at least 2, {2,5} from 2 to 5, and no number over 100.
def parse_count():
    global at
    start = at
    at += 1
    low = number()
    high = low
    if peek() == ",":
        at, high = at + 1, MANY
    if high == MANY and peek() != "}":
        high = number()
    at += 1
    if pat[at - 1 : at] != "}" or low < 0 or low > 100 or high < low or (high > 100 and high != MANY):
        raise PatternError(f"bad {{m,n}} at {start}")
    return low, high

def number():
    global at
    digits = ""
    while "0" <= peek() <= "9":
        digits += pat[at]
        at += 1
    return int(digits) if digits else -1

def parse_atom():
    global at, group_count
    c = pat[at]
    at += 1
    if c in "*+?{":
        raise PatternError(f"nothing to repeat at {at - 1}")
    if c == ".":
        return {"t": "any"}
    if c == "^":
        return {"t": "start"}
    if c == "$":
        return {"t": "end"}
    if c == "(":
        group_count += 1
        n = group_count
        x = parse_alt()
        if peek() != ")":
            raise PatternError(f"missing ) at {at}")
        at += 1
        return {"t": "group", "x": x, "n": n}
    if c == "[":
        return parse_class()
    if c == "\\":
        return escape()
    return {"t": "char", "c": c}

# [abc], [a-z0-9], [^ab]: one character that is, or with ^ is not, in the class.
def parse_class():
    global at
    start = at - 1
    negated = peek() == "^"
    if negated:
        at += 1
    ranges = []
    while peek() != "]":
        if at >= len(pat):
            raise PatternError(f"missing ] at {start}")
        low = item()
        if low["t"] == "class":
            ranges += low["ranges"]  # \d in a class brings every range of \d
            continue
        high = low
        if peek() == "-" and peek(1) not in ("]", ""):
            at += 1
            high = item()
        if high["t"] != "char" or high["c"] < low["c"]:
            raise PatternError(f"bad range at {at - 1}")
        ranges.append([low["c"], high["c"]])
    at += 1
    return {"t": "class", "ranges": ranges, "not": negated}

# One character of a class.
def item():
    global at
    at += 1
    return escape() if pat[at - 1] == "\\" else {"t": "char", "c": pat[at - 1]}

# \d a digit, \w a letter, digit or _, \s a space or a tab. \ before any other sign is that sign: \. is a dot.
ESCAPES = {"d": [["0", "9"]], "w": [["a", "z"], ["A", "Z"], ["0", "9"], ["_", "_"]], "s": [[" ", " "], ["\t", "\t"]]}

def escape():
    global at
    c = peek()
    at += 1
    if c == "":
        raise PatternError(f"nothing after \\ at {at - 2}")
    if c in ESCAPES:
        return {"t": "class", "ranges": ESCAPES[c], "not": False}
    if "a" <= c <= "z" or "A" <= c <= "Z" or "0" <= c <= "9":
        raise PatternError(f"bad escape \\{c} at {at - 2}")
    return {"t": "char", "c": c}

# The tree as one line, such as seq('a', rep(0, many, 'b')).
def show(node):
    t = node["t"]
    if t == "seq":
        return "seq(" + ", ".join(map(show, node["items"])) + ")"
    if t == "rep":
        high = "many" if node["max"] == MANY else node["max"]
        return f"{'lazy' if node['lazy'] else 'rep'}({node['min']}, {high}, {show(node['x'])})"
    if t == "group":
        return f"group({node['n']}, {show(node['x'])})"
    if t == "alt":
        return "alt(" + ", ".join(map(show, node["options"])) + ")"
    if t == "class":
        ranges = [low if low == high else f"{low}-{high}" for low, high in node["ranges"]]
        return "[" + ("^" if node["not"] else "") + "".join(ranges) + "]"
    if t == "char":
        return f"'{node['c']}'"
    return t

# The matcher tries a node at text[i], then calls k, the rest of the match, with where the node ended. When the
# rest fails, it comes back and tries another way, if the node has one: that is backtracking.
steps = 0
spans = []  # where each group matched, [-1, -1] when it did not
# (a+)+b tries every way to split the a's before it fails, so its steps double with each a. A limit keeps the
# prompt from hanging.
# Each node a match goes into is one call deeper, and a long text means many: past DEEPEST, rx gives up too, at the
# same depth in both languages, long before Python's own limit of about 1000 calls.
LIMIT = 100000
DEEPEST = 120
depth = 0

class GaveUp(Exception):
    pass

def m(node, i, k):
    global steps, depth
    steps += 1
    if steps > LIMIT:
        raise GaveUp(f"gave up after {LIMIT} steps")
    depth += 1
    try:
        if depth > DEEPEST:
            raise GaveUp(f"too deep: more than {DEEPEST} calls inside each other")
        return fit(node, i, k)
    finally:
        depth -= 1

# The node itself: does it fit at text[i], and does the rest, k, match after it?
def fit(node, i, k):
    t = node["t"]
    if t == "char":
        return i < len(text) and text[i] == node["c"] and k(i + 1)
    if t == "any":
        return i < len(text) and k(i + 1)
    if t == "start":
        return i == 0 and k(i)
    if t == "end":
        return i == len(text) and k(i)
    if t == "rep":
        return rep(node, 0, i, k)
    if t == "group":
        def then(j):
            old = spans[node["n"]]
            spans[node["n"]] = [i, j]  # the group matched from i to j, unless the rest fails
            if k(j):
                return True
            spans[node["n"]] = old
            return False
        return m(node["x"], i, then)
    if t == "alt":
        return any(m(x, i, k) for x in node["options"])
    if t == "class":
        inside = i < len(text) and any(low <= text[i] <= high for low, high in node["ranges"])
        return i < len(text) and inside != node["not"] and k(i + 1)
    return seq(node["items"], 0, i, k)

# A sequence: the first item, then the rest of the sequence, then k.
def seq(items, n, i, k):
    return k(i) if n == len(items) else m(items[n], i, lambda j: seq(items, n + 1, j, k))

# The heart of the classic question: at x*, take one more x and stay on x*, or stop. Greedy: one more first, and
# stop only when that fails. A pass of x that matched nothing ends the repeat, or x* could go round for ever.
# Lazy: stop first, and one more x only when the rest fails.
def rep(node, count, i, k):
    def again(j):
        return k(j) if j == i and count >= node["min"] else rep(node, count + 1, j, k)

    def more():
        return count < node["max"] and m(node["x"], i, again)

    def stop():
        return count >= node["min"] and k(i)

    return (stop() or more()) if node["lazy"] else (more() or stop())

# Try the tree at each start in turn: the first start where it matches wins. match tries only the start of the text.
def search(tree, anywhere):
    global steps, spans
    steps = 0
    for start in range(len(text) + 1 if anywhere else 1):
        spans = [[-1, -1] for _ in range(group_count + 1)]
        ends = []
        if m(tree, start, lambda j: ends.append(j) or True):
            spans[0] = [start, ends[0]]
            return spans
    return None

# The machine: the tree compiled into a program, then run on every way at once, so it never backtracks. Each
# instruction is a dict: a leaf to fit, a split into two ways (x first), a jump, or the match.
prog = []

def emit(ins):
    if len(prog) >= 5000:
        raise PatternError("the program is too long for the machine")
    prog.append(ins)
    return ins

def compile_node(node):
    t = node["t"]
    if t == "seq":
        for x in node["items"]:
            compile_node(x)
    elif t == "group":
        compile_node(node["x"])  # the machine finds where a match is, not its groups
    elif t == "alt":
        either(node["options"])
    elif t == "rep":
        for _ in range(node["min"]):
            compile_node(node["x"])
        # x* loops back to one split; x{2,4} has a split before each of its optional copies.
        loop = len(prog)
        splits = []
        for _ in range(node["min"], node["min"] + 1 if node["max"] == MANY else node["max"]):
            splits.append(emit({"op": "split", "x": len(prog) + 1, "y": 0}))
            compile_node(node["x"])
        if node["max"] == MANY:
            emit({"op": "jmp", "x": loop})
        for split in splits:
            split["x"], split["y"] = (len(prog), split["x"]) if node["lazy"] else (split["x"], len(prog))
    else:
        emit({"op": "leaf", "node": node})

# a|b|c: split to a or to the rest, and a jumps over the rest.
def either(options):
    if len(options) == 1:
        return compile_node(options[0])
    split = emit({"op": "split", "x": len(prog) + 1, "y": 0})
    compile_node(options[0])
    jump = emit({"op": "jmp", "x": 0})
    split["y"] = len(prog)
    either(options[1:])
    jump["x"] = len(prog)

def program(tree):
    prog.clear()
    compile_node(tree)
    prog.append({"op": "match"})
    return prog

def show_ins(n, ins):
    if ins["op"] == "leaf":
        return f"{n} {show(ins['node'])}"
    if ins["op"] == "split":
        return f"{n} split {ins['x']} {ins['y']}"
    if ins["op"] == "jmp":
        return f"{n} jmp {ins['x']}"
    return f"{n} match"

# A thread is one way through the program: the instruction it waits at, and where its match started. add follows
# jumps, splits and anchors at once, until each way waits at a leaf or at the match. A way that comes to an
# instruction another way reached first is dropped: from there it would only do the same again.
def add(threads, seen, first, i):
    global steps
    todo = [first]
    while todo:
        pc, start = todo.pop()
        if pc in seen:
            continue
        seen.add(pc)
        steps += 1
        ins = prog[pc]
        if ins["op"] == "jmp":
            todo.append((ins["x"], start))
        elif ins["op"] == "split":
            todo += [(ins["y"], start), (ins["x"], start)]  # x on top of the pile, so x goes first
        elif ins["op"] == "leaf" and ins["node"]["t"] in ("start", "end"):
            if fit(ins["node"], i, lambda j: True):
                todo.append((pc + 1, start))
        else:
            threads.append((pc, start))  # a leaf to fit at text[i], or the match

# All threads move one character at a time, together, a thread that started earlier first. An instruction holds
# one thread at most, so the steps grow with the text times the program, and never faster.
def machine():
    global steps
    steps = 0
    threads, seen = [], set()
    found = None
    for i in range(len(text) + 1):
        if found is None:
            add(threads, seen, (0, i), i)  # a new way, for a match that starts here
        after, after_seen = [], set()
        for pc, start in threads:
            ins = prog[pc]
            if ins["op"] == "match":
                found = [start, i]  # the ways after this one are less preferred, so they stop here
                break
            steps += 1  # a leaf tried at text[i]: fit, not m, so the backtracker's limits do not apply
            if ins["op"] == "leaf" and fit(ins["node"], i, lambda j: True):
                add(after, after_seen, (pc + 1, start), i + 1)
        threads, seen = after, after_seen
    return found

def span(s):
    return "none" if s[0] < 0 else f'"{text[s[0]:s[1]]}" at {s[0]} to {s[1]}'

# One command, and its answer.
def run(line):
    global text
    name, _, rest = line.partition(" ")
    if name == "help":
        return "\n".join(HELP)
    # The pattern is one word, and the text is everything after the space that ends it.
    pattern, _, said = rest.lstrip().partition(" ")
    helps = [each for each in HELP if each.partition(" ")[0] == name]
    if not helps:
        return f"unknown command: {name}. Type help for the list."
    if not pattern:
        return "usage: " + helps[0].split("  ")[0]
    try:
        tree = parse(pattern)
        if name == "tree":
            return show(tree)
        if name == "program":
            return ", ".join(show_ins(n, ins) for n, ins in enumerate(program(tree)))
        text = said
        if name == "ways":
            ways = []
            program(tree)
            add(ways, set(), (0, 0), 0)
            return ", ".join(show_ins(pc, prog[pc]) for pc, _ in ways)
        if name == "race":
            return race(tree)
        found = search(tree, name != "match")
        if name == "steps":
            return (f"matched {span(found[0])}" if found else "no match") + f" after {steps} steps"
        if not found:
            return "no match"
        if name == "groups":
            return ", ".join(f"{n} {span(s)}" for n, s in enumerate(found))
        return f"matched {span(found[0])}"
    except PatternError as error:
        return f"error: {error}"
    except GaveUp as error:
        return str(error)
    except RecursionError:  # groups inside groups, hundreds deep, can still use up the stack while the pattern is read
        return "too deep for the call stack"

# Both engines find the pattern in the text, each counting its own steps.
def race(tree):
    program(tree)
    answers = []
    for name in ("backtracking", "machine"):
        try:
            found = machine() if name == "machine" else (search(tree, True) or [None])[0]
            answers.append(f"{name} " + (f"matched {span(found)}" if found else "no match") + f" after {steps} steps")
        except GaveUp as error:
            answers.append(f"{name} {error}")
    return "; ".join(answers)

print("rx: ready. Type help for the commands.")
while True:
    try:
        # The prompt rx> shows only when you type at a terminal, not when another program sends the commands.
        line = input("rx> " if sys.stdin.isatty() else "").strip()
    except EOFError:  # the input has ended
        break
    if line.partition(" ")[0] == "exit":
        break
    if line:
        print(run(line))
