# search: a search engine over a folder of text files, with no library.
# Type index docs, then search fox. Start it with: python search.py
import hashlib
import json
import itertools
import math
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
    "search <words>        the files with every word",
    "search <a> OR <b>     the files with either",
    'search "<words>"      the words side by side',
    "search <start>*       any word that starts so",
    "search <word>~        the word or one close to it",
    "words <text>          the words kept from a text",
    "rank <tf|tfidf|bm25>  how results are ordered",
    "stats                 how big the index is",
    "vocab <start>         the words that start so",
    "complete <start>      the same, the most used first",
    "distance <a> <b>      the edits from a to b",
    "help                  this list",
    "exit                  stop search",
]

# Words too common to say anything about a file: left out of the index and of every query.
STOP = {"a", "an", "and", "are", "as", "at", "be", "by", "for", "from", "in", "is", "it", "of", "on", "or", "the", "to", "was"}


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
    return [(stem(word), place) for place, word in enumerate(words) if word not in STOP]


# Cut common endings, so cats is cat and running is run.
def stem(word):
    if len(word) <= 3:
        return word
    if word.endswith("ies"):
        return word[:-3] + "y"
    if re.search(r"(ss|x|ch|sh)es$", word):
        return word[:-2]
    if word.endswith("s") and not re.search(r"(ss|us|is)$", word):
        return word[:-1]
    if word.endswith("ing") and len(word) > 5:
        return single(word[:-3])
    if word.endswith("ed") and len(word) > 4:
        return single(word[:-2])
    return word


# runn becomes run.
def single(word):
    return word[:-1] if re.search(r"([^aeiouls])\1$", word) else word


# The index: for each word, its postings (each file that holds it, with the places).
# For each file, its length in words.
index = {"folder": "", "files": {}, "words": {}}

# The index is kept in index.json, so a restart keeps it.
FILE = "index.json"


# Write a new file, then rename it over the old one: a crash leaves one whole file.
def save():
    global sorted_words
    sorted_words = None
    with open(FILE + ".new", "w", encoding="utf-8") as file:
        file.write(json.dumps(index, ensure_ascii=False, separators=(",", ":")))
    os.replace(FILE + ".new", FILE)


# Read index.json back, if it is there.
def load():
    global index
    if os.path.exists(FILE):
        with open(FILE, encoding="utf-8") as file:
            index = json.load(file)


# Put each word of a file in the index, with its places.
def add(file, text, digest):
    words = tokens(text)
    for word, place in words:
        index["words"].setdefault(word, {}).setdefault(file, []).append(place)
    index["files"][file] = {"hash": digest, "length": len(words)}


# Take a file out of every word's postings. A word no file holds goes too.
def forget(file):
    for word, files in list(index["words"].items()):
        if files.pop(file, None) is not None and not files:
            del index["words"][word]
    index["files"].pop(file, None)


# Bring the index up to date: only a new or changed file is read in again.
def update(folder, names):
    index["folder"] = folder
    counts = {"new": 0, "changed": 0, "unchanged": 0, "removed": 0}
    # A file of the index not in the folder was deleted, or is of another folder.
    for file in list(index["files"]):
        if file not in names:
            forget(file)
            counts["removed"] += 1
    for file in names:
        text = read(os.path.join(folder, file))
        digest = hashlib.sha256(text.encode()).hexdigest()[:16]
        was = index["files"].get(file)
        what = "new" if not was else "unchanged" if was.get("hash") == digest else "changed"
        counts[what] += 1
        if what == "unchanged":
            continue
        if was:
            forget(file)
        add(file, text, digest)
    save()
    return f"indexed {folder}: " + ", ".join(f"{n} {what}" for what, n in counts.items() if n)


# Every word of the index, sorted, so words that start alike stand together.
sorted_words = None


# A binary search finds the first word with the prefix; the others follow it.
def starting_with(prefix):
    global sorted_words
    if sorted_words is None:
        sorted_words = sorted(index["words"])
    low, high = 0, len(sorted_words)
    while low < high:
        middle = (low + high) // 2
        if sorted_words[middle] < prefix:
            low = middle + 1
        else:
            high = middle
    return list(itertools.takewhile(lambda word: word.startswith(prefix), sorted_words[low:]))


# The words a query word stands for: ca* for each word that starts with ca.
def expand(word):
    start = word[:-1]
    if word.endswith("*") and word not in expanded:
        expanded[word] = starting_with(start)
    # A short word may be 1 edit off, a longer one 2.
    most = 2 if len(start) > 4 else 1
    if word.endswith("~") and word not in expanded:
        expanded[word] = sorted(each for each, _ in near(start, most))
    return expanded.get(word, [word])


# Each is found once a search and kept till the next.
expanded = {}


# A query word's postings: for ca*, café's, cat's and catalog's merged.
def postings(word):
    merged = {}
    for each in expand(word):
        for file, places in index["words"].get(each, {}).items():
            merged.setdefault(file, []).extend(places)
    return merged


# The edit distance: the fewest letters to add, take away or change to turn a into b.
# row[j]: the distance from the first i letters of a to the first j of b.
def distance(a, b):
    row = list(range(len(b) + 1))
    for i in range(1, len(a) + 1):
        following = [i]
        for j in range(1, len(b) + 1):
            following.append(min(row[j] + 1, following[j - 1] + 1, row[j - 1] + (0 if a[i - 1] == b[j - 1] else 1)))
        row = following
    return row[len(b)]


compared = 0  # words measured by the last search


# The words of the index at most most edits away, each with its distance.
def near(word, most):
    global compared
    found = []
    for each in index["words"]:
        # An edit changes the length by 1 at most, so skip a word too long or too short.
        if abs(len(each) - len(word)) > most:
            continue
        compared += 1
        d = distance(word, each)
        if d <= most:
            found.append((each, d))
    return found


# The closest word, 2 edits at most. On a tie: more files, then the order.
def nearest(word):
    found = sorted(near(word, 2), key=lambda pair: (pair[1], -len(index["words"][pair[0]]), pair[0]))
    return found[0][0] if found else ""


# For each query word the index lacks, the closest word it has.
def suggest(words):
    fixes = [nearest(word) for word in words if not re.search(r"[*~]$", word) and word not in index["words"]]
    return f". Did you mean {' '.join(word for word in fixes if word)}?" if any(fixes) else ""


# How well a file matches a query.
# tf counts the words. tf-idf weighs each by its rarity: a word in every file counts nothing.
# bm25: each repeat adds less, and a long file needs more of a word.
rank = "bm25"
K1, B = 1.2, 0.75


def score(file, words):
    total = 0
    for word in words:
        files = postings(word)
        tf = len(files.get(file, []))
        if not tf:
            continue
        if rank == "tf":
            total += tf
        if rank == "tfidf":
            total += tf * math.log(len(index["files"]) / len(files))
        if rank == "bm25":
            total += bm25(tf, len(files), index["files"][file]["length"])
    return total


# One word's bm25 part: tf times in a file of this length, in df files.
def bm25(tf, df, length):
    n = len(index["files"])
    average = sum(each["length"] for each in index["files"].values()) / n
    idf = math.log(1 + (n - df + 0.5) / (df + 0.5))
    return idf * (tf * (K1 + 1)) / (tf + K1 * (1 - B + B * (length / average)))


# The terms of a group of the query: a file must hold every one.
# A term: a word, or a "phrase", each word with its place in it.
def terms_of(group):
    terms = re.findall(r'"[^"]*"|[^\s"]+', group)

    # ca* is kept as typed, in lower case. foks~ is cut first, to fok~.
    def term_of(term):
        if term.endswith("*"):
            return [(unicodedata.normalize("NFC", term).lower(), 0)]
        if term.endswith("~"):
            return [(word + "~", 0) for word, _ in tokens(term)[:1]]
        return tokens(term)

    return [term for term in map(term_of, terms) if term]


# The files where a term's words stand one after the other. A word is a phrase of one.
def holders(phrase):
    first, start = phrase[0]
    found = set()
    for file, places in postings(first).items():
        def there(at):
            return all(at + place - start in postings(word).get(file, []) for word, place in phrase)

        if any(there(at) for at in places):
            found.add(file)
    return found


# A few words around the first match, each query word in [brackets].
def snippet(file, words):
    path = os.path.join(index["folder"], file)
    text = unicodedata.normalize("NFC", read(path)) if os.path.exists(path) else ""
    spans = list(WORD.finditer(text))
    hits = {place for word, place in tokens(text) if word in words}
    if not hits:
        return "(the file changed since it was indexed)"
    first = min(hits)
    start, stop = max(0, first - 4), min(len(spans), first + 6)
    line = "..." if start > 0 else ""
    for i in range(start, stop):
        between = text[spans[i - 1].end() : spans[i].start()] if i > start else ""
        line += re.sub(r"\s+", " ", between) + (f"[{spans[i].group()}]" if i in hits else spans[i].group())
    return line + ("..." if stop < len(spans) else "")


# Run one command and give back the answer.
def run(name, rest):
    global rank
    global compared
    if name == "index":
        if not rest:
            return "usage: index <folder>"
        names = files_of(rest)
        if not names:
            return f"no .txt files found in {rest}"
        return update(rest, names)
    if name == "search":
        if not index["files"]:
            return "the index is empty: index a folder first"
        groups = [terms for terms in map(terms_of, re.split(r"\s+OR\s+", rest)) if terms]
        if not groups:
            return "usage: search <words>. Stop words such as the are left out."
        expanded.clear()
        compared = 0
        words = list(dict.fromkeys(word for terms in groups for term in terms for word, _ in term))
        found = set()
        for terms in groups:
            each = [holders(term) for term in terms]
            found |= set.intersection(*each)
        def measured():
            return f"\nmeasured the distance to {count(compared, 'word')} of {len(index['words'])}" if compared else ""

        if not found:
            return f"no file holds {rest}{suggest(words)}{measured()}"
        ranked = sorted(((score(file, words), file) for file in found), key=lambda pair: (-pair[0], pair[1]))
        marked = [each for word in words for each in expand(word)]
        lines = [f"{i + 1}. {file} {value:.3f}: {snippet(file, marked)}" for i, (value, file) in enumerate(ranked[:5])]
        for word in [each for each in words if re.search(r"[*~]$", each)]:
            lines.insert(0, f"{word} stands for {', '.join(expand(word))}")
        if compared:
            lines.insert(0, measured().strip())
        if len(ranked) > 5:
            lines.append(f"and {count(len(ranked) - 5, 'more file')}")
        return "\n".join([f"{count(len(found), 'file')}, ranked by {rank}:", *lines])
    if name == "words":
        # Each word with its place: a stop word leaves a gap.
        words = [f"{word}@{place}" for word, place in tokens(rest)]
        return f"{count(len(words), 'word')}: {' '.join(words)}" if words else "no words to keep in that text"
    if name == "rank":
        if rest not in ("tf", "tfidf", "bm25"):
            return "usage: rank <tf|tfidf|bm25>"
        rank = rest
        return f"results are ranked by {rank} now"
    if name == "stats":
        if not index["files"]:
            return "the index is empty: index a folder first"
        if not index["words"]:
            return f"the index holds {count(len(index['files']), 'file')} and no words"
        total = sum(len(files) for files in index["words"].values())
        places = sum(len(each) for files in index["words"].values() for each in files.values())
        size = os.path.getsize(FILE) if os.path.exists(FILE) else 0
        return f"files {len(index['files'])}, words {len(index['words'])}, postings {total}, places {places}, index.json {size} bytes"
    if name == "vocab":
        found = starting_with(unicodedata.normalize("NFC", rest).lower())
        if not found:
            return f"no word of the index starts with {rest}"
        return f"{count(len(found), 'word')}: {', '.join(found[:20])}{', ...' if len(found) > 20 else ''}"
    if name == "complete":
        # The words that start so, those in more files first.
        found = [(word, len(index["words"][word])) for word in starting_with(unicodedata.normalize("NFC", rest).lower())]
        if not found:
            return f"no word of the index starts with {rest}"
        found.sort(key=lambda pair: (-pair[1], pair[0]))
        return ", ".join(f"{word} ({count(files, 'file')})" for word, files in found[:5])
    if name == "distance":
        words = rest.split(" ")
        if len(words) != 2:
            return "usage: distance <a> <b>"
        return f"from {words[0]} to {words[1]}: {count(distance(*words), 'edit')}"
    if name == "help":
        return "\n".join(HELP)
    return f"unknown command: {name}. Type help for the list."


load()
holds = f"{count(len(index['files']), 'file')} of {index['folder']}" if index["files"] else "nothing"
print(f"search: ready, the index holds {holds}. Type help for the commands.")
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
