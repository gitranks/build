# limiter: a rate limiter, written from nothing, with no library.
# You type hit alice, and it answers allowed or denied. Start it with: python limiter.py
import re
import sys

# Read and write UTF-8 with plain line ends on every system, Windows too.
sys.stdin.reconfigure(encoding="utf-8")
sys.stdout.reconfigure(encoding="utf-8", newline="\n")

# The commands the limiter knows, as help shows them.
HELP = [
    "wait <seconds>        move the clock on, such as wait 2.5",
    "time                  say what the clock reads",
    "help                  this list",
    "exit                  stop the limiter",
]

# The clock, in milliseconds. Only wait moves it, and the real clock is never read, so every run is the same.
now = 0


# A whole number of thousandths as a decimal: 2500 is 2.5, and 3000 is 3.
def num(thousandths):
    return str(thousandths // 1000) if thousandths % 1000 == 0 else str(thousandths / 1000)


def secs(ms):
    return num(ms) + "s"


# Seconds as typed, such as 2.5, in whole milliseconds; None when the text is not a number of that shape.
def parse_seconds(text):
    return round(float(text) * 1000) if re.fullmatch(r"[0-9]{1,6}(\.[0-9]{1,3})?", text or "") else None


# Run one command, its name and then its words, and give back the answer: always one line.
def run(words):
    global now
    name, word = (words + [None])[:2]
    if name == "wait":
        ms = parse_seconds(word)
        if ms is None:
            return "usage: wait <seconds>, such as wait 2.5"
        now += ms
        return f"the clock is at {secs(now)}"
    if name == "time":
        return f"the clock is at {secs(now)}"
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
