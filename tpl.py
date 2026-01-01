# tpl: a template engine written from nothing, with no library and no template feature of the language.
# It fills a page with data from a JSON file. Start it with: python tpl.py
import codecs
import json
import math
import re
import sys
from types import SimpleNamespace

# UTF-8 and plain line ends on every system, Windows too.
sys.stdin.reconfigure(encoding="utf-8", errors="replace")
codecs.register_error("tpl", lambda e: ("\ufffd".encode() * (e.end - e.start), e.end))  # as Node writes half an emoji
sys.stdout.reconfigure(encoding="utf-8", newline="\n", errors="tpl")


# A mistake in a page or a file: tpl prints it and waits for the next command.
class TplError(Exception):
    pass


def fail(message, where=""):
    raise TplError(f"{where}: {message}" if where else message)


MISSING = object()  # a name the data does not have
strict = True  # a missing name is an error; with strict off it prints nothing
MAX_DEPTH = 10  # includes inside includes


# Split a page into text, {{ }} and {% %}. A - inside the braces takes the white space beside it away.
def tokenize(file, src):
    tokens = []

    def where(at):
        lines = src[:at].split("\n")
        return f"{file}, line {len(lines)}, column {len(lines[-1]) + 1}"

    at = 0
    trim = False
    while at < len(src):
        found = re.compile(r"\{\{|\{%").search(src, at)
        start = found.start() if found else len(src)
        text = src[at:start]
        if trim:
            kept = re.sub(r"^[ \t\r\n]+", "", text)
            at += len(text) - len(kept)  # the text starts after it
            text = kept
        if src[start + 2 : start + 3] == "-":
            text = re.sub(r"[ \t\r\n]+\Z", "", text)
        if text:
            tokens.append({"kind": "text", "text": text, "where": where(at)})
        if start == len(src):
            break
        close = "}}" if src[start + 1] == "{" else "%}"
        end = src.find(close, start + 2)
        if end < 0:
            fail(f"{src[start : start + 2]} is never closed with {close}", where(start))
        inner = src[start + 2 : end]
        trim = inner.endswith("-")
        tokens.append({"kind": "var" if close == "}}" else "tag", "text": re.sub(r"^-|-\Z", "", inner).strip(), "where": where(start)})
        at = end + 2
    return tokens


# A name, such as user.name or items.0, then filters, such as | upper or | default("you").
def expr(text, where):
    m = re.fullmatch(r"""([A-Za-z_]\w*(?:\.\w+)*)((?: *\| *\w+(?:\( *(?:"[^"]*"|'[^']*') *\))?)*)""", text, re.A)
    if not m:
        fail(f'expected a name such as user.name, found "{text}"', where)
    filters = re.findall(r"""\| *(\w+)(?:\( *(?:"([^"]*)"|'([^']*)') *\))?""", m[2], re.A)
    for name, _, _ in filters:
        if name not in FILTERS:
            fail(f"unknown filter: {name}", where)
    return {"path": m[1].split("."), "filters": [(name, a or b) for name, a, b in filters], "where": where}


# Turn the tokens into a tree: an if or a for holds the nodes up to its end tag.
def parse(tokens):
    i = 0
    def block(ends, opener=None):
        nonlocal i
        nodes = []
        while i < len(tokens):
            t, i = tokens[i], i + 1
            word, *rest = t["text"].split() or [""]
            if t["kind"] == "text":
                nodes.append(t)
            elif t["kind"] == "var":
                nodes.append({"kind": "var", "e": expr(t["text"], t["where"])})
            elif word in ends:
                return nodes, word
            elif word == "if":
                e = expr(" ".join(rest), t["where"])
                yes, end = block(["else", "endif"], t)
                no = block(["endif"], t)[0] if end == "else" else []
                nodes.append({"kind": "if", "e": e, "yes": yes, "no": no})
            elif word == "for" and re.fullmatch(r"[A-Za-z_]\w*", rest[0] if rest else "", re.A) and rest[1:2] == ["in"]:
                e = expr(" ".join(rest[2:]), t["where"])
                nodes.append({"kind": "for", "name": rest[0], "e": e, "body": block(["endfor"], t)[0]})
            elif word == "include" and re.fullmatch(r'"[^"]+"', " ".join(rest)):
                nodes.append({"kind": "include", "file": " ".join(rest)[1:-1], "where": t["where"]})
            elif word in ("else", "endif", "endfor"):
                fail(f"{word} without {'for' if word == 'endfor' else 'if'}", t["where"])
            else:
                fail(f"unknown tag: {t['text']}", t["where"])
        if opener:
            fail(f"{opener['text'].split()[0]} is never closed with {ends[-1]}", opener["where"])
        return nodes, ""

    return block([])[0]


def read(file, where=""):
    try:
        with open(file, encoding="utf-8", errors="replace", newline="") as f:
            return f.read()
    except (OSError, ValueError):
        fail(f"no file {file}", where)


def load(file, where="", depth=0):
    if depth > MAX_DEPTH:
        fail(f"includes go deeper than {MAX_DEPTH}: does a page include itself?", where)
    return parse(tokenize(file, read(file, where)))


# The data: a JSON file of one object, or none.
def read_data(file):
    if not file:
        return {}
    try:
        with open(file, encoding="utf-8", errors="replace", newline="") as f:
            data = json.loads(f.read(), parse_constant=int)  # int refuses NaN and Infinity, as JSON does
    except (OSError, ValueError):
        fail(f"{file} is missing or not JSON")
    if not isinstance(data, dict):
        fail(f'{file} must hold one object, such as {{"name": "Ada"}}')
    return data


# Follow a name through the data: user.name, or items.0 for a list's first item. Only keys the data really has.
def get(data, path):
    for key in path:
        if isinstance(data, list) and re.fullmatch("[0-9]+", key):
            data = data[int(key)] if int(key) < len(data) else MISSING
        elif isinstance(data, dict) and key in data:
            data = data[key]
        else:
            return MISSING
    return data


# One rule for numbers in both languages: two decimals at most, no zeros at the end.
def num(x):
    if not abs(x) < 1e13:
        fail("a number too big to print")
    cents = math.floor(x * 100 + 0.5)
    digits = str(abs(cents)).rjust(3, "0")
    return ("-" if cents < 0 else "") + re.sub(r"\.?0+$", "", f"{digits[:-2]}.{digits[-2:]}")


# A value as text: true, false, nothing for null and missing, a list as its items.
def show(v):
    if isinstance(v, str):
        return v
    if isinstance(v, bool):
        return "true" if v else "false"
    if isinstance(v, (int, float)):
        return num(v)
    if isinstance(v, list):
        return ", ".join(show(x) for x in v)
    return "" if v is None or v is MISSING else "[object]"


# The five signs that mean something in HTML, each as an entity.
ESCAPES = {"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#x27;"}


def escape(text):
    return re.sub(r"""[&<>"']""", lambda m: ESCAPES[m[0]], text)


FILTERS = {
    "upper": lambda v, arg: show(v).upper(),
    "lower": lambda v, arg: show(v).lower(),
    "length": lambda v, arg: len(v) if isinstance(v, list) else len(show(v)),
    "default": lambda v, arg: arg if v is None or v is MISSING or v == "" else v,
    "join": lambda v, arg: arg.join(show(x) for x in v) if isinstance(v, list) else show(v),
    "safe": lambda v, arg: v,
}


# In an if: false, null, a missing name, 0, "", [] and {} are false, all else true.
def truthy(v):
    return v is not MISSING and bool(v)


# A missing name skips all filters but default.
def filter_(name, v, arg):
    return v if v is MISSING and name != "default" else FILTERS[name](v, arg)


def evaluate(e, data):
    v = get(data, e["path"])
    for name, arg in e["filters"]:
        v = filter_(name, v, arg)
    return v


def need(v, name, where):
    if v is MISSING and strict:
        fail(f"no value for {name}", where)
    return v


def print_(v, safe):
    return show(v) if safe else escape(show(v))


def is_safe(e):
    return any(name == "safe" for name, _ in e["filters"])


# The data inside a for: the data, the item, and loop.index, loop.first and loop.last.
def scopes(items, name, data, where):
    if items is None or items is MISSING:
        return []
    if not isinstance(items, list):
        fail("for needs a list", where)
    n = len(items)
    return [{**data, name: x, "loop": {"index": k + 1, "first": k == 0, "last": k == n - 1}} for k, x in enumerate(items)]


visits = 0  # the nodes the renderer looked at, to decide what to do with each


# The tree walker: do what each node says.
def render(nodes, data, depth=0):
    global visits
    out = ""
    for n in nodes:
        visits += 1
        if n["kind"] == "text":
            out += n["text"]
        elif n["kind"] == "var":
            out += print_(need(evaluate(n["e"], data), ".".join(n["e"]["path"]), n["e"]["where"]), is_safe(n["e"]))
        elif n["kind"] == "if":
            out += render(n["yes"] if truthy(evaluate(n["e"], data)) else n["no"], data, depth)
        elif n["kind"] == "for":
            items = need(evaluate(n["e"], data), ".".join(n["e"]["path"]), n["e"]["where"])
            for scope in scopes(items, n["name"], data, n["e"]["where"]):
                out += render(n["body"], scope, depth)
        else:
            out += render(load(n["file"], n["where"], depth + 1), data, depth + 1)
    return out


# The compiler: write, once, the code of a function that renders the page, then run it each time.
lit = repr  # a literal by repr: quotes, backslashes and line ends escaped


def gen_expr(e, d):
    code = f"h.get(d{d}, [{', '.join(lit(key) for key in e['path'])}])"
    for name, arg in e["filters"]:
        code = f"h.filter_({lit(name)}, {code}, {lit(arg)})"
    return code


def gen_need(e, d):
    return f"h.need({gen_expr(e, d)}, {lit('.'.join(e['path']))}, {lit(e['where'])})"


def gen(nodes, d, pad, depth=0):  # pad: the spaces in front of each line
    global visits
    code = ""
    for n in nodes:
        visits += 1
        if n["kind"] == "text":
            code += f"{pad}out.append({lit(n['text'])})\n"
        elif n["kind"] == "var":
            code += f"{pad}out.append(h.print_({gen_need(n['e'], d)}, {is_safe(n['e'])}))\n"
        elif n["kind"] == "if":
            code += f"{pad}if h.truthy({gen_expr(n['e'], d)}):\n{gen(n['yes'], d, pad + '    ', depth)}"
            code += f"{pad}else:\n{gen(n['no'], d, pad + '    ', depth)}"
        elif n["kind"] == "for":
            code += f"{pad}for d{d + 1} in h.scopes({gen_need(n['e'], d)}, {lit(n['name'])}, d{d}, {lit(n['e']['where'])}):\n"
            code += gen(n["body"], d + 1, pad + "    ", depth)
        else:  # an include's code goes in whole
            code += gen(load(n["file"], n["where"], depth + 1), d, pad, depth + 1)
    return code or f"{pad}pass\n"


def compile_(nodes):
    code = f"def run(d0, h):\n    out = []\n{gen(nodes, 0, '    ')}    return ''.join(out)\n"
    space = {}
    try:
        exec(compile(code, "tpl", "exec"), space)
    except SyntaxError as e:
        fail(f"the code tpl wrote does not run: {type(e).__name__}")
    return space["run"]


helpers = SimpleNamespace(get=get, filter_=filter_, need=need, print_=print_, truthy=truthy, scopes=scopes)  # what the code may call
mode = "walk"


HELP = [
    "render <page> [data]   fill the page with a JSON file of data",
    "tokens <page>          the pieces of the page",
    "tree <page>            the tree of the page",
    "strict on|off          a missing name: an error, or nothing",
    "code <page>            the code of the page",
    "mode walk|compile      how render works",
    "compare <page> [data]  do both ways render the same?",
    "count <page> [data]    the nodes looked at in 100 renders",
    "help                   this list",
    "exit                   stop tpl",
]


# The tree, a node a line, what an if or a for holds moved two spaces in.
def expr_text(e):
    return " | ".join([".".join(e["path"])] + [f'{name}("{arg}")' if arg else name for name, arg in e["filters"]])


def tree(nodes, indent=""):
    lines = []
    for n in nodes:
        if n["kind"] == "text":
            lines.append(f"{indent}text {json.dumps(n['text'], ensure_ascii=False)}")
        elif n["kind"] == "var":
            lines.append(f"{indent}var {expr_text(n['e'])}")
        elif n["kind"] == "include":
            lines.append(f'{indent}include "{n["file"]}"')
        elif n["kind"] == "for":
            lines += [f"{indent}for {n['name']} in {expr_text(n['e'])}", *tree(n["body"], indent + "  ")]
        else:
            lines += [f"{indent}if {expr_text(n['e'])}", *tree(n["yes"], indent + "  ")]
            lines += [f"{indent}else", *tree(n["no"], indent + "  ")] if n["no"] else []
    return lines


def write(text):  # a page, with one line end at its end
    print(text, end="" if text.endswith("\n") else "\n")


def command(word, args):
    global strict, mode, visits
    if word == "help":
        print("\n".join(HELP))
    elif word == "render" and len(args) > 0:
        data = read_data(args[1] if len(args) > 1 else None)
        nodes = load(args[0])
        write(render(nodes, data) if mode == "walk" else compile_(nodes)(data, helpers))
    elif word == "tokens" and len(args) == 1:
        for t in tokenize(args[0], read(args[0])):
            print(f"{t['where']}: {t['kind']} {json.dumps(t['text'], ensure_ascii=False)}")
    elif word == "tree" and len(args) == 1:
        print("\n".join(tree(load(args[0]))) or "an empty page")
    elif word == "strict" and args[:1] in (["on"], ["off"]):
        strict = args[0] == "on"
        print(f"strict: {args[0]}")
    elif word == "code" and len(args) == 1:
        print(gen(load(args[0]), 0, "").rstrip())
    elif word == "mode" and args[:1] in (["walk"], ["compile"]):
        mode = args[0]
        print(f"mode: {mode}")
    elif word == "compare" and len(args) > 0:
        data = read_data(args[1] if len(args) > 1 else None)
        nodes = load(args[0])
        print("they agree" if render(nodes, data) == compile_(nodes)(data, helpers) else "they differ")
    elif word == "count" and len(args) > 0:
        data = read_data(args[1] if len(args) > 1 else None)
        nodes = load(args[0])
        if not nodes:
            return print("an empty page")
        visits = 0
        for _ in range(100):
            render(nodes, data)
        walked, visits = visits, 0
        run = compile_(nodes)
        for _ in range(100):
            run(data, helpers)
        print(f"walker: {walked} node visits; compiled: {visits}, all while compiling")
    else:
        usage = [line for line in HELP if line.startswith(word + " ")]
        print(f"usage: {usage[0]}" if usage else f"unknown command: {word}. Type help for the list.")


# The prompt: read a line, answer it, again, until exit or the end of the input.
def repl():
    while True:
        try:
            line = input("tpl> " if sys.stdin.isatty() else "")  # a prompt only for a person at a terminal
        except EOFError:  # the input has ended
            break
        word, *args = line.split() or [""]
        if word == "exit":
            break
        try:
            if word:
                command(word, args)
        except TplError as e:
            print(f"error: {e}")


repl()
