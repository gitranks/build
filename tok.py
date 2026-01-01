# tok: a tokenizer that learns its pieces of text by byte pair encoding, written from nothing, with no library.
# You train it on a text, then encode turns any text into token ids. Start it with: python tok.py
import sys

# Read and write UTF-8 with plain line ends on every system, Windows too.
sys.stdin.reconfigure(encoding="utf-8", errors="replace", newline="\n")
sys.stdout.reconfigure(encoding="utf-8", newline="\n")

# The commands tok knows, as help shows them.
HELP = [
    "encode <text>          text to token ids, and each token's bytes",
    "decode <ids>           token ids back to text",
    "help                   this list",
    "exit                   stop tok",
]

# The tokens tok knows, by id: the bytes of each. Ids 0 to 255 are the 256 bytes.
vocab = [[b] for b in range(256)]


# "1 token", "2 tokens": a count and its word.
def many(n, word):
    return f"{n} {word}" + ("" if n == 1 else "s")

# Text to UTF-8 bytes: 1 for a, 2 for é, 4 for 😀. Every text has bytes, so none is unknown.
def to_bytes(text):
    return list(text.encode("utf-8"))

# A token's bytes in brackets: printable ASCII as it is, any other byte as \x and two hex digits.
def show(data):
    return "[" + "".join("\\\\" if b == 92 else chr(b) if 32 <= b < 127 else f"\\x{b:02x}" for b in data) + "]"

# The bytes of one token.
def piece(token):
    return vocab[token]

# Bytes back to text. Bytes that are not a whole character become �.
def to_text(data):
    return bytes(data).decode("utf-8", "replace")

# Text in quotes: a backslash doubled, and a control character, such as a line end, as \x and two hex digits.
def quote(text):
    return '"' + "".join("\\\\" if c == "\\" else f"\\x{ord(c):02x}" if c < " " or c == "\x7f" else c for c in text) + '"'

# The ids of a line such as 104 105, or None when a word is not a whole number from 0 to 9999999.
def read_ids(text):
    words = [word for word in text.split(" ") if word]
    if not words or not all(len(word) <= 7 and c in "0123456789" for word in words for c in word):
        return None
    return [int(word) for word in words]

# Text to token ids.
def encode(text):
    return to_bytes(text)

# Token ids to text: the bytes of each token joined, then read as text.
def decode(ids):
    return to_text([b for token in ids for b in piece(token)])

# Answer one command with one line. The first word is the command, the rest its text.
def run(line):
    name, _, rest = line.partition(" ")
    if name == "help":
        return "\n".join(HELP)
    if name == "encode":
        if not rest:
            return "usage: encode <text>"
        ids = encode(rest)
        return f"{many(len(ids), 'token')}: {' '.join(map(str, ids))} | " + "".join(show(piece(token)) for token in ids)
    if name == "decode":
        ids = read_ids(rest)
        if ids is None or any(token >= len(vocab) for token in ids):
            return f"usage: decode <ids>, each a number from 0 to {len(vocab) - 1}"
        return quote(decode(ids))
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
