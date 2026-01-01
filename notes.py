# notes: search over your own notes, and answers from them, written from nothing, with no library.
# Start it: python3 notes.py on macOS and Linux, python notes.py or py notes.py on Windows. Then type add notes.
import os
import sys
from pathlib import Path

# Read and write UTF-8 with plain line ends on every system, Windows too.
sys.stdin.reconfigure(encoding="utf-8")
sys.stdout.reconfigure(encoding="utf-8", newline="\n")

# The commands you can type, as help shows them.
HELP = "\n".join([
    "help             this list",
    "add <folder>     read the notes of a folder",
    "exit             stop notes",
])

def count(n, word):
    return f"{n or 'no'} {word}{'' if n == 1 else 's'}"

# Every Markdown note of a folder, in the order of their names.
def read_notes(folder):
    names = sorted(name for name in os.listdir(folder) if name.endswith(".md"))
    return [{"file": f"{folder}/{name}", "text": Path(folder, name).read_text(encoding="utf-8-sig")} for name in names]

# Read a folder's notes.
def add(folder):
    folder = folder.rstrip("\\/")
    if not folder:
        return print("notes: add which folder? Such as: add notes")
    if not os.path.isdir(folder):
        return print(f"notes: there is no folder {folder}")
    notes = read_notes(folder)
    if not notes:
        return print(f"notes: {folder} has no .md notes")
    for note in notes:
        print(f"{note['file']}: {count(len(note['text'].split()), 'word')}")

# Do one command you typed.
def run(command, arg):
    if command == "help":
        print(HELP)
    elif command == "add":
        add(arg)
    else:
        print(f"notes: unknown command {command}. Type help for the commands.")

# Read your lines one at a time. The prompt shows only at a terminal, not when a program sends the lines.
def line():
    if sys.stdin.isatty():
        print("notes> ", end="", flush=True)
    return sys.stdin.readline() or None

print("notes: ready. Type help for the commands.")
while (said := line()) is not None:
    text = said.strip()
    command, _, arg = text.partition(" ")
    if command == "exit":
        break
    if text:
        run(command, arg.strip())
