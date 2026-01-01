# search: a search engine over a folder of text files, with no library.
# Type index docs, then search fox. Start it with: python search.py
import sys

# Read and write UTF-8 with plain line ends on every system, Windows too.
sys.stdin.reconfigure(encoding="utf-8")
sys.stdout.reconfigure(encoding="utf-8", newline="\n")

# The commands, as help lists them.
HELP = [
    "help                  this list",
    "exit                  stop search",
]


# Run one command and give back the answer.
def run(name, rest):
    if name == "help":
        return "\n".join(HELP)
    return f"unknown command: {name}. Type help for the list."


print("search: ready. Type help for the commands.")
while True:
    try:
        # The prompt only at a terminal.
        line = input("search> " if sys.stdin.isatty() else "")
    except EOFError:  # the input has ended
        break
    words = line.split()
    if words[:1] == ["exit"]:
        break
    if words:
        print(run(words[0], " ".join(words[1:])))
