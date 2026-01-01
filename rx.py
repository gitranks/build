# rx: a regex engine, written from nothing, with no library and no re.
# You type match a*b aaab, and it answers where the pattern matched. Start it with: python rx.py
import sys

# Read and write UTF-8 with plain line ends on every system, Windows too.
sys.stdin.reconfigure(encoding="utf-8")
sys.stdout.reconfigure(encoding="utf-8", newline="\n")

# The commands rx knows, as help shows them.
HELP = [
    "help                     this list",
    "exit                     stop rx",
]

# One command, and its answer.
def run(line):
    name, _, rest = line.partition(" ")
    if name == "help":
        return "\n".join(HELP)
    return f"unknown command: {name}. Type help for the list."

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
