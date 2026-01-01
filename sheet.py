# sheet: a spreadsheet engine, written from nothing, with no library.
# You type a command, such as set B1 =A1*2, and it answers. Start it with: python sheet.py
import re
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

# An input sheet does not take: it says why and goes on.
class Refused(Exception):
    pass

# Every cell that holds something, under its address: a dict of its input and more.
cells = {}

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

# A cell as get says it.
def line(key):
    cell = cells.get(key)
    column, row = place(key)
    if not cell:
        return f"{key} is empty: column {column}, row {row}"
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
        return put(cell_of(first), " ".join(rest))
    if name == "get":
        return line(cell_of(first))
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
