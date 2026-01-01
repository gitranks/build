# tok: a tokenizer that learns its pieces of text by byte pair encoding, written from nothing, with no library.
# You train it on a text, then encode turns any text into token ids. Start it with: python tok.py
import sys

# Read and write UTF-8 with plain line ends on every system, Windows too.
sys.stdin.reconfigure(encoding="utf-8", errors="replace", newline="\n")
sys.stdout.reconfigure(encoding="utf-8", newline="\n")

# The commands tok knows, as help shows them.
HELP = [
    "help                   this list",
    "exit                   stop tok",
]

# Answer one command with one line. The first word is the command, the rest its text.
def run(line):
    name, _, rest = line.partition(" ")
    if name == "help":
        return "\n".join(HELP)
    return f"unknown command: {name}. Type help for the list."

print("tok: ready. Type help for the commands.")
while True:
    try:
        # The prompt tok> shows only when you type at a terminal, not when another program sends the commands.
        # A line ends at \n, and spaces, tabs and line ends at its two ends are cut, as in TypeScript.
        line = input("tok> " if sys.stdin.isatty() else "").strip(" \t\r\n")
    except EOFError:  # the input has ended
        break
    if line.partition(" ")[0] == "exit":
        break
    if line:
        print(run(line))
