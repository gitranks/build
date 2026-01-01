# limiter: a rate limiter, written from nothing, with no library.
# You type hit alice, and it answers allowed or denied. Start it with: python limiter.py
import sys

# Read and write UTF-8 with plain line ends on every system, Windows too.
sys.stdin.reconfigure(encoding="utf-8")
sys.stdout.reconfigure(encoding="utf-8", newline="\n")

# The commands the limiter knows, as help shows them.
HELP = [
    "help                  this list",
    "exit                  stop the limiter",
]


# Run one command, its name and then its words, and give back the answer: always one line.
def run(words):
    name = words[0]
    if name == "help":
        return "\n".join(HELP)
    return f"unknown command: {name}. Type help for the list."


print("limiter: ready. Type help for the commands.")
while True:
    try:
        # The prompt limiter> shows only when you type at a terminal, not when another program sends the commands.
        line = input("limiter> " if sys.stdin.isatty() else "")
    except EOFError:  # the input has ended
        break
    words = line.split()
    if words[:1] == ["exit"]:
        break
    if words:
        print(run(words))
