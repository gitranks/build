# jp: a JSON parser written from nothing, with no library and without the json module that comes with Python.
# Type a line of JSON, such as [1, "two", true], and jp writes back the value it read. Start it with: python jp.py
import sys

# Read and write UTF-8 with plain line ends on every system, Windows too.
sys.stdin.reconfigure(encoding="utf-8")
sys.stdout.reconfigure(encoding="utf-8", newline="\n")


HELP = [
    "help                  this list",
    "exit                  stop jp",
]


# A command, such as help: True when the line was one.
def command(word, rest):
    if word == "help":
        print("\n".join(HELP))
    else:
        return False
    return True


# The prompt: read a line, answer it, and again, until exit or the end of the input.
def repl():
    while True:
        try:
            line = input("jp> " if sys.stdin.isatty() else "")  # a prompt only for a person at a terminal
        except EOFError:  # the input has ended
            break
        word = line.split()[0] if line.split() else ""
        if word == "exit":
            break
        if word and not command(word, line.strip()[len(word) :].strip()):
            print(f"jp reads no JSON yet: {line.strip()}")


repl()
