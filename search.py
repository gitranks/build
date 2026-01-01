# search: a search engine over a folder of text files, with no library.
# Type index docs, then search fox. Start it with: python search.py
import os
import sys
import re
import unicodedata

# Read and write UTF-8 with plain line ends on every system, Windows too.
sys.stdin.reconfigure(encoding="utf-8")
sys.stdout.reconfigure(encoding="utf-8", newline="\n")

# The commands, as help lists them.
HELP = [
    "index <folder>        read the .txt files of a folder",
    "search <word>         the files with the word",
    "words <text>          the words kept from a text",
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


# A file's text. A byte that is not UTF-8 becomes a mark, as in TypeScript.
def read(path):
    with open(path, "rb") as file:
        return file.read().decode("utf-8", "replace")

# A word: letters and digits, in any alphabet.
WORD = re.compile(r"[^\W_]+")


# A text's words in NFC and lower case, each with its place.
def tokens(text):
    words = [word.lower() for word in WORD.findall(unicodedata.normalize("NFC", text))]
    return [(word, place) for place, word in enumerate(words)]


# The index: for each word, its postings (each file that holds it, with the places).
# For each file, its length in words.
index = {"folder": "", "files": {}, "words": {}}


# Put each word of a file in the index, with its places.
def add(file, text):
    words = tokens(text)
    for word, place in words:
        index["words"].setdefault(word, {}).setdefault(file, []).append(place)
    index["files"][file] = {"length": len(words)}


# Run one command and give back the answer.
def run(name, rest):
    global index
    if name == "index":
        if not rest:
            return "usage: index <folder>"
        names = files_of(rest)
        if not names:
            return f"no .txt files found in {rest}"
        index = {"folder": rest, "files": {}, "words": {}}
        for file in names:
            add(file, read(os.path.join(rest, file)))
        words = sum(file["length"] for file in index["files"].values())
        return f"indexed {rest}: {count(len(names), 'file')}, {count(words, 'word')}"
    if name == "search":
        if not rest:
            return "usage: search <word>"
        if not index["files"]:
            return "the index is empty: index a folder first"
        # No file is read: the index gives the files.
        word = next((word for word, _ in tokens(rest)), "")
        found = sorted(index["words"].get(word, {}))
        return f"{count(len(found), 'file')}: {', '.join(found)}" if found else f"no file holds {rest}"
    if name == "words":
        words = [word for word, _ in tokens(rest)]
        return f"{count(len(words), 'word')}: {' '.join(words)}" if words else "no words in that text"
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
