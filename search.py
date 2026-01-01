# search: a search engine over a folder of text files, with no library.
# Type index docs, then search fox. Start it with: python search.py
import os
import sys

# Read and write UTF-8 with plain line ends on every system, Windows too.
sys.stdin.reconfigure(encoding="utf-8")
sys.stdout.reconfigure(encoding="utf-8", newline="\n")

# The commands, as help lists them.
HELP = [
    "index <folder>        read the .txt files of a folder",
    "help                  this list",
    "exit                  stop search",
]


# "no files", "1 file", "2 files": a count and its word.
def count(n, what):
    return f"{n or 'no'} {what}{'' if n == 1 else 's'}"


# The .txt files of a folder, sorted: a folder gives its names in no fixed order.
def files_of(folder):
    if not os.path.isdir(folder):
        return []
    return sorted(name for name in os.listdir(folder) if name.endswith(".txt") and os.path.isfile(os.path.join(folder, name)))


# Run one command and give back the answer.
def run(name, rest):
    if name == "index":
        if not rest:
            return "usage: index <folder>"
        names = files_of(rest)
        if not names:
            return f"no .txt files found in {rest}"
        size = sum(os.path.getsize(os.path.join(rest, file)) for file in names)
        return f"read {rest}: {count(len(names), 'file')}, {count(size, 'byte')}"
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
