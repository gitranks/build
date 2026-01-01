# server: a model server that batches requests, written from nothing, with no library.
# Callers send requests, and a slow stand-in model writes each reply a token at a time. Start it with: python server.py
import sys

# Read and write UTF-8 with plain line ends on every system, Windows too.
sys.stdin.reconfigure(encoding="utf-8")
sys.stdout.reconfigure(encoding="utf-8", newline="\n")

# The commands server knows, as help shows them.
HELP = [
    "help                    this list",
    "exit                    stop server",
]


# Run one command, its name and then its words, and give back the answer.
def run(words):
    name, rest = words[0], words[1:]
    if name == "help":
        return "\n".join(HELP)
    return f"unknown command: {name}. Type help for the list."


print("server: ready. Type help for the commands.")
while True:
    try:
        # The prompt server> shows only when you type at a terminal, not when another program sends the commands.
        line = input("server> " if sys.stdin.isatty() else "")
    except EOFError:  # the input has ended
        break
    words = line.split()
    if words[:1] == ["exit"]:
        break
    if words:
        print(run(words))
