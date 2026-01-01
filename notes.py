# notes: search over your own notes, and answers from them, written from nothing, with no library.
# Start it: python3 notes.py on macOS and Linux, python notes.py or py notes.py on Windows. Then type add notes.
import json
import os
import re
import sys
import urllib.request
from pathlib import Path

# Read and write UTF-8 with plain line ends on every system, Windows too.
sys.stdin.reconfigure(encoding="utf-8")
sys.stdout.reconfigure(encoding="utf-8", newline="\n")

# The model server and its models: Ollama here, unless --url, --embed-model and --model say another.
def option(name, fallback):
    at = sys.argv.index(name) if name in sys.argv else 0
    return sys.argv[at + 1] if 0 < at < len(sys.argv) - 1 and sys.argv[at + 1] else fallback

SERVER = option("--url", "http://127.0.0.1:11434/v1")
EMBED = option("--embed-model", "nomic-embed-text")

# The commands you can type, as help shows them.
HELP = "\n".join([
    "help             this list",
    "add <folder>     read the notes of a folder",
    "chunks           list the chunks of the notes",
    "exit             stop notes",
])

def count(n, word):
    return f"{n or 'no'} {word}{'' if n == 1 else 's'}"

# A chunk is a dict: a piece of a note (text), and where it is (file, heading).
chunks = []
NONE = "notes: no notes yet. Add a folder first, such as: add notes"

def source(c):
    return f"{c['file']} > {c['heading']}" if c["heading"] else c["file"]

def input_of(c):  # what is embedded: the chunk's text
    return c["text"]

# Every Markdown note of a folder, in the order of their names.
def read_notes(folder):
    names = sorted(name for name in os.listdir(folder) if name.endswith(".md"))
    return [{"file": f"{folder}/{name}", "text": Path(folder, name).read_text(encoding="utf-8-sig")} for name in names]

# Cut a note into chunks: one for each heading's section.
def split(file, text):
    found = []
    # Each section starts at a heading line, such as "## Watering".
    for section in re.split(r"\n(?=#{1,6}\s)", "\n" + text):
        first, *rest = section.split("\n")
        title = re.match(r"#{1,6}\s+(.*)", first)
        heading = title.group(1).strip() if title else ""
        words = " ".join(rest if title else [first, *rest]).split()
        if words:
            found.append({"file": file, "heading": heading, "text": " ".join(words), "vector": []})
    return found

# Send a request to the model server, and give back its answer.
def post(path, body):
    headers = {"Content-Type": "application/json"}
    request = urllib.request.Request(SERVER + path, json.dumps(body).encode(), headers)
    with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(request) as response:
        return json.load(response)

# The embedding of each text: a list of numbers, close together for texts that mean the same.
def embed(texts):
    answer = post("/embeddings", {"model": EMBED, "input": texts})
    return [item["embedding"] for item in sorted(answer["data"], key=lambda item: item["index"])]

# Read a folder's notes.
def add(folder):
    global chunks
    folder = folder.rstrip("\\/")
    if not folder:
        return print("notes: add which folder? Such as: add notes")
    if not os.path.isdir(folder):
        return print(f"notes: there is no folder {folder}")
    notes = read_notes(folder)
    if not notes:
        return print(f"notes: {folder} has no .md notes")
    fresh = [c for note in notes for c in split(note["file"], note["text"])]
    for c in fresh:
        c["vector"] = embed([input_of(c)])[0]
    chunks = [c for c in chunks if not c["file"].startswith(f"{folder}/")] + fresh
    print(f"notes: {count(len(notes), 'note')}, {count(len(fresh), 'chunk')}: embedded {count(len(fresh), 'chunk')}, one call each")

# Do one command you typed.
def run(command, arg):
    if command == "help":
        print(HELP)
    elif command == "add":
        add(arg)
    elif command == "chunks":
        print("\n".join(f"{source(c)}: {count(len(c['text'].split(' ')), 'word')}, {count(len(c['vector']), 'number')}" for c in chunks) or NONE)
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
