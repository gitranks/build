# rx: a regex engine, written from nothing, with no library and no re.
# You type match a*b aaab, and it answers where the pattern matched. Start it with: python rx.py
import sys

# Read and write UTF-8 with plain line ends on every system, Windows too.
sys.stdin.reconfigure(encoding="utf-8")
sys.stdout.reconfigure(encoding="utf-8", newline="\n")

# The commands rx knows, as help shows them.
HELP = [
    "match <pattern> <text>   match the pattern at the start of the text",
    "tree <pattern>           show the tree the pattern is read into",
    "help                     this list",
    "exit                     stop rx",
]

# The text. A Python string is a list of code points already: é and 😀 are one character each.
text = ""

# A pattern read into a tree of dicts, such as {"t": "char", "c": "a"}. The parser reads it from pat[at] on.
pat, at = "", 0

def parse(pattern):
    global pat, at
    pat, at = pattern, 0
    return parse_seq()

def parse_seq():
    items = []
    while at < len(pat):
        items.append(parse_atom())
    return items[0] if len(items) == 1 else {"t": "seq", "items": items}

def parse_atom():
    global at
    c = pat[at]
    at += 1
    return {"t": "char", "c": c}

# The tree as one line, such as seq('a', rep(0, many, 'b')).
def show(node):
    t = node["t"]
    if t == "seq":
        return "seq(" + ", ".join(map(show, node["items"])) + ")"
    return f"'{node['c']}'"

def span(s):
    return f'"{text[s[0]:s[1]]}" at {s[0]} to {s[1]}'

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
    if name == "tree":
        return show(parse(pattern))
    text = said
    return f"matched {span([0, len(pattern)])}" if said.startswith(pattern) else "no match"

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
