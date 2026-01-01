# tok: a tokenizer that learns its pieces of text by byte pair encoding, written from nothing, with no library.
# You train it on a text, then encode turns any text into token ids. Start it with: python tok.py
import heapq
import sys

# Read and write UTF-8 with plain line ends on every system, Windows too.
sys.stdin.reconfigure(encoding="utf-8", errors="replace", newline="\n")
sys.stdout.reconfigure(encoding="utf-8", newline="\n")

# The commands tok knows, as help shows them.
HELP = [
    "encode <text>          text to token ids, and each token's bytes",
    "decode <ids>           token ids back to text",
    "pairs <text>           the most frequent pairs side by side",
    "merge <text>           merge the top pair into a new token",
    "train <file> <merges>  learn up to this many merges from a file",
    "vocab                  the tokens tok knows",
    "roundtrip <text>       encode, decode, and compare",
    "save <file>            write the merges to a file",
    "load <file>            read the merges from a file",
    "count <text>           characters, bytes and tokens",
    "compare <text>         the tokens with fewer merges",
    "race <file> <merges>   train and encode both ways, and count the work",
    "heap <numbers>         push numbers on a heap, then pop them",
    "help                   this list",
    "exit                   stop tok",
]

# A special token: tok never splits it, and it gets the id after the last merge.
END = "<|end|>"

# The tokens tok knows, by id: the bytes of each. Ids 0 to 255 are the 256 bytes.
vocab = [[b] for b in range(256)]
merges = []  # the merges learned, in order: merge 0 made token 256, merge 1 made 257, and so on
# The work: pairs counted, and pairs looked at to find the top one or to encode.
work = {"counted": 0, "looked": 0}


# "1 token", "2 tokens": a count and its word.
def many(n, word):
    return f"{n} {word}" + ("" if n == 1 else "s")

# Text to UTF-8 bytes: 1 for a, 2 for é, 4 for 😀. Every text has bytes, so none is unknown.
def to_bytes(text):
    return list(text.encode("utf-8"))

# A token's bytes in brackets: printable ASCII as it is, any other byte as \x and two hex digits.
def show(data):
    return "[" + "".join("\\\\" if b == 92 else chr(b) if 32 <= b < 127 else f"\\x{b:02x}" for b in data) + "]"

# The bytes of one token. The special token's id is the one after the last merge.
def piece(token):
    return to_bytes(END) if token == len(vocab) else vocab[token]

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

# A byte's kind: 1 a letter (or any byte beyond ASCII), 2 a digit, 3 a space or line end, 4 the rest.
def kind(b):
    return 1 if 97 <= (b | 32) <= 122 or b >= 128 else 2 if 48 <= b <= 57 else 3 if b in (9, 10, 13, 32) else 4

# Split bytes into words: a run of one kind, with the space before it, so no token crosses a word.
def split(data):
    def before(j):
        return data[j] == 32 and j + 1 < len(data) and kind(data[j + 1]) != 3

    words, i = [], 0
    while i < len(data):
        start = i
        if before(i):
            i += 1
        k = kind(data[i])
        i += 1
        while i < len(data) and kind(data[i]) == k and not (k == 3 and before(i)):
            i += 1
        words.append(data[start:i])
    return words

# The words of a text, each with how often it appears.
def words_of(text):
    seen = {}
    # A special token splits the text, and is never part of a word.
    for word in [word for part in text.split(END) for word in split(to_bytes(part))]:
        seen[tuple(word)] = seen.get(tuple(word), 0) + 1
    return [[list(word), n] for word, n in seen.items()]

# How often each pair sits side by side, a word counted as often as it appears.
def count_pairs(words):
    counts = {}
    for ids, n in words:
        for pair in zip(ids, ids[1:]):
            counts[pair] = counts.get(pair, 0) + n
            work["counted"] += 1
    return counts

# The pairs as (first id, second id, count), the most frequent first.
def ranked(counts):
    work["looked"] += len(counts)
    # On a tie, the pair with the smaller first id comes first, then the smaller second id: never the order counted.
    return sorted(((a, b, n) for (a, b), n in counts.items()), key=lambda p: (-p[2], p[0], p[1]))

# The ids with each pair a, b side by side, from the left, made into the one id new.
def merge(ids, pair, new):
    out, i = [], 0
    while i < len(ids):
        if ids[i] == pair[0] and i + 1 < len(ids) and ids[i + 1] == pair[1]:
            out.append(new)
            i += 2
        else:
            out.append(ids[i])
            i += 1
    return out

# How many tokens the words make in all.
def tokens(words):
    return sum(len(ids) * n for ids, n in words)

# Learn merges: count the pairs, make the top one a new token, and again, until count merges or no pair repeats.
def train(text, count, fast=True):
    global merges, vocab
    merges, vocab = [], vocab[:256]
    work["counted"] = work["looked"] = 0
    words = words_of(text)
    before = tokens(words)
    # The fast way counts once and keeps the counts. where says which words hold each pair.
    counts, where = {}, {}

    # Add the pairs of word w to the counts, or take them away when sign is -1.
    def tally(w, sign):
        ids, n = words[w]
        for pair in zip(ids, ids[1:]):
            now = counts.get(pair, 0) + sign * n
            if now:
                counts[pair] = now
            else:
                del counts[pair]
            where.setdefault(pair, set()).add(w)
            work["counted"] += 1
            changed.add(pair)

    # Each count that changed goes on the heap. A stale entry is skipped when popped.
    # heapq keeps the smallest entry first, so an entry is (-count, first id, second id).
    heap, changed = [], set()

    def offer():
        for pair in changed:
            if pair in counts:
                heapq.heappush(heap, (-counts[pair], *pair))
        changed.clear()

    def top():
        while heap:
            n, a, b = heapq.heappop(heap)
            work["looked"] += 1
            if counts.get((a, b)) == -n:
                return a, b, -n
        return 0, 0, 0

    for w in range(len(words) if fast else 0):
        tally(w, 1)
    offer()
    seen = 0
    while len(merges) < count:
        a, b, n = top() if fast else (ranked(count_pairs(words)) or [(0, 0, 0)])[0]
        if n < 2:
            break
        merges.append([a, b])
        vocab.append(vocab[a] + vocab[b])
        # The fast way merges only the words that hold the pair, and changes only their counts.
        for w in sorted(where.get((a, b), ())) if fast else range(len(words)):
            if fast:
                tally(w, -1)
            words[w][0] = merge(words[w][0], (a, b), len(vocab) - 1)
            if fast:
                tally(w, 1)
        offer()
        seen = n
    if not merges:
        return "nothing learned: no pair comes twice"
    x, y = merges[-1]
    last = f"{len(vocab) - 1} {show(vocab[-1])} = {show(vocab[x])} + {show(vocab[y])}, seen {seen} times"
    early = ", then no pair came twice" if len(merges) < count else ""
    done = f"counted {work['counted']} pairs, looked at {work['looked']}"
    return f"learned {many(len(merges), 'merge')}{early}, {before} tokens became {tokens(words)}. The last: {last}. Work: {done}"

# One word to ids: each merge in the order learned. up_to uses only the first merges.
def encode_word(word, up_to=None):
    ids = word
    for m in range(len(merges) if up_to is None else up_to):
        work["looked"] += len(ids)
        ids = merge(ids, merges[m], 256 + m)
    return ids

# The same ids with less work: a heap holds each pair that has a merge, the earliest learned first, then the
# left one. A merge offers the pairs beside it, and a stale entry is skipped. The work: each entry taken off.
def encode_by_rank(word):
    rank, ids, heap = {tuple(pair): m for m, pair in enumerate(merges)}, list(word), []
    after, before = list(range(1, len(ids) + 1)), list(range(-1, len(ids) - 1))
    def pair_at(i):
        return rank.get((ids[i], ids[after[i]])) if i >= 0 and after[i] < len(ids) else None
    def offer(i):
        if pair_at(i) is not None:
            heapq.heappush(heap, (pair_at(i), i))
    for i in range(len(ids)):
        offer(i)
    while heap:
        r, i = heapq.heappop(heap)
        work["looked"] += 1
        if ids[i] is not None and pair_at(i) == r:
            j = after[i]
            ids[i], ids[j], after[i] = 256 + r, None, after[j]
            if after[j] < len(ids):
                before[after[j]] = i
            offer(before[i])
            offer(i)
    return [token for token in ids if token is not None]

# Text to token ids.
# Each part between special tokens on its own, each word of a part on its own.
def encode(text, up_to=None):
    ids = []
    for i, part in enumerate(text.split(END)):
        each = [encode_by_rank(word) if up_to is None else encode_word(word, up_to) for word in split(to_bytes(part))]
        ids += ([len(vocab)] if i else []) + [token for word in each for token in word]
    return ids

# Token ids to text: the bytes of each token joined, then read as text.
def decode(ids):
    return to_text([b for token in ids for b in piece(token)])

# Train both ways, then encode each different word, and count the work of each.
def race(text, count):
    train(text, count, False)
    if not merges:
        return "nothing learned: no pair comes twice"
    learned, plain = list(merges), f"Train plain: counted {work['counted']} pairs, looked at {work['looked']}"
    train(text, count)
    same = "the same merges" if learned == merges else "NOT the same merges"
    fast = f"fast: counted {work['counted']}, looked at {work['looked']}"
    work["looked"] = 0
    ids = [token for word, _ in words_of(text) for token in encode_word(word)]
    encoded = f"Encode each different word: looked at {work['looked']} pairs"
    work["looked"] = 0
    by_rank = [token for word, _ in words_of(text) for token in encode_by_rank(word)]
    same_ids = "the same ids" if ids == by_rank else "NOT the same ids"
    return f"{many(len(merges), 'merge')}, {same}. {plain}, {fast}. {encoded}, by rank {work['looked']}, {same_ids}"

# Answer one command with one line. The first word is the command, the rest its text.
def run(line):
    global merges, vocab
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
        if ids is None or any(token > len(vocab) for token in ids):
            return f"usage: decode <ids>, each a number from 0 to {len(vocab)}"
        return quote(decode(ids))
    if name == "pairs":
        top = ranked(count_pairs(words_of(rest)))
        if not top:
            return "usage: pairs <text>, a text of 2 bytes at least"
        return ", ".join(f"{show([a])}{show([b])} {n}" for a, b, n in top[:5])
    if name == "merge":
        a, b, n = (ranked(count_pairs(words_of(rest))) or [(0, 0, 0)])[0]
        if n < 2:
            return "usage: merge <text>, a text where a pair comes twice"
        ids = merge(to_bytes(rest), (a, b), 256)
        pieces = "".join(show([a, b] if token == 256 else [token]) for token in ids)
        return f"{show([a])} + {show([b])} = 256, seen {n} times: {' '.join(map(str, ids))} | {pieces}"
    words = [word for word in rest.split(" ") if word]
    count = (read_ids(words[1] if len(words) > 1 else "") or [0])[0]
    if name in ("train", "race"):
        if len(words) != 2 or not 1 <= count <= 1000:
            return f"usage: {name} <file> <merges>, merges from 1 to 1000"
        try:
            with open(words[0], encoding="utf-8", errors="replace", newline="") as file:
                text = file.read()
        except (OSError, ValueError):
            return f"can not read the file {words[0]}"
        return race(text, count) if name == "race" else train(text, count)
    if name == "vocab":
        first = ", ".join(f"{256 + m} {show(vocab[256 + m])}" for m in range(min(10, len(merges))))
        learned = f"{many(len(merges), 'merge')}. The first: {first}" if merges else "no merges yet: train to learn some"
        return f"{many(len(vocab) + 1, 'token')}: 256 bytes, the special {END} as {len(vocab)}, and {learned}"
    if name == "roundtrip":
        if not rest:
            return "usage: roundtrip <text>"
        ids = encode(rest)
        back = decode(ids)
        # A token is part of a character when its bytes, made text and back, are not the same bytes.
        parts = sum(1 for token in ids if to_bytes(to_text(piece(token))) != piece(token))
        cut = f", {parts} of them only part of a character" if parts else ""
        return ("the same text" if back == rest else "NOT the same text") + f": {quote(back)}, from {many(len(ids), 'token')}{cut}"
    if name in ("save", "load"):
        if len(words) != 1:
            return f"usage: {name} <file>"
        if name == "save":
            if not merges:
                return "nothing to save: train first"
            try:
                with open(words[0], "w", encoding="utf-8", newline="\n") as file:
                    file.write("\n".join(["tok 1"] + [f"{a} {b}" for a, b in merges]) + "\n")
            except (OSError, ValueError):
                return f"can not write the file {words[0]}"
            return f"saved {many(len(merges), 'merge')} to {words[0]}"
        try:
            with open(words[0], encoding="utf-8", errors="replace", newline="") as file:
                lines = [line for line in file.read().split("\n") if line]
        except (OSError, ValueError):
            return f"can not read the file {words[0]}"
        pairs = [read_ids(line) or [] for line in lines[1:]]
        # Each line is a pair of ids tok knows by then: a byte, or a token an earlier line made.
        if lines[:1] != ["tok 1"] or not pairs or any(len(ids) != 2 or any(token >= 256 + m for token in ids) for m, ids in enumerate(pairs)):
            return f"{words[0]} is not a file of merges that tok saved"
        merges, vocab = pairs, vocab[:256]
        for a, b in merges:
            vocab.append(vocab[a] + vocab[b])
        return f"loaded {many(len(merges), 'merge')} from {words[0]}"
    if name == "count":
        if not rest:
            return "usage: count <text>"
        counts = f"{many(len(rest), 'character')}, {many(len(to_bytes(rest)), 'byte')}, {many(len(encode(rest)), 'token')}"
        # The tokens of each word, its space before it left out.
        words = [word for part in rest.split(END) for word in split(to_bytes(part)) if kind(word[-1]) != 3]
        each = [f"{to_text(word[1:] if word[0] == 32 else word)} {len(encode_word(word))}" for word in words]
        return f"{counts}. Each word: {', '.join(each)}" if each else counts
    if name == "compare":
        if not rest:
            return "usage: compare <text>"
        # Every first part of the list of merges is a smaller tokenizer of its own.
        sizes = sorted({m for m in (0, 10, 50, 100, 200, 500, len(merges)) if m <= len(merges)})
        return ", ".join(f"{256 + m} ids: {many(len(encode(rest, m)), 'token')}" for m in sizes)
    if name == "heap":
        numbers = read_ids(rest)
        if numbers is None or any(n > 999999 for n in numbers):
            return "usage: heap <numbers>, each from 0 to 999999"
        # heapq keeps the smallest first, so each number goes on as its negative, and the largest comes off first.
        heap = []
        for n in numbers:
            heapq.heappush(heap, -n)
        return " ".join(str(-heapq.heappop(heap)) for _ in numbers)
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
