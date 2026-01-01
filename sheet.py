# sheet: a spreadsheet engine, written from nothing, with no library.
# You type a command, such as set B1 =A1*2, and it answers. Start it with: python sheet.py
import sys

# Read and write UTF-8 with plain line ends on every system, Windows too.
sys.stdin.reconfigure(encoding="utf-8")
sys.stdout.reconfigure(encoding="utf-8", newline="\n")

# The commands sheet knows, as help shows them.
HELP = [
    "help                this list",
    "exit                stop sheet",
]

# Run one command and give back the answer.
def run(words):
    name = words[0]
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
