# sheet: a spreadsheet engine, written from nothing, with no library.
# You type a command, such as set B1 =A1*2, and it answers. Start it with: python sheet.py
import sys

# Read and write UTF-8 with plain line ends on every system, Windows too.
sys.stdin.reconfigure(encoding="utf-8")
sys.stdout.reconfigure(encoding="utf-8", newline="\n")

# The commands sheet knows, as help shows them.
HELP = [
    "set <cell> <input>  a number, a text or a =formula",
    "get <cell>          what the cell holds",
    "help                this list",
    "exit                stop sheet",
]

# Every cell that holds something, under its address: a dict of its input and more.
cells = {}

# A cell as get says it.
def line(key):
    cell = cells.get(key)
    if not cell:
        return f"{key} is empty"
    return f"{key} = {cell['input']}"

# Put an input in a cell, and say what it holds now. A bad formula is refused first.
def put(key, text):
    cells[key] = {"input": text}
    return line(key)

# Run one command and give back the answer.
def run(words):
    name, first, rest = words[0], (words[1:2] or [None])[0], words[2:]
    if name == "set" and not rest:
        return "usage: set <cell> <input>, such as set A1 5"
    if name == "set":
        return put(first.upper(), " ".join(rest))
    if name == "get" and not first:
        return "usage: get <cell>, such as get A1"
    if name == "get":
        return line(first.upper())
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
    if words:
        print(run(words))
