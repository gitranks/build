# tpl: a template engine written from nothing, with no library and no template feature of the language.
# It fills a page with data from a JSON file. Start it with: python tpl.py
import sys

# UTF-8 and plain line ends on every system, Windows too.
sys.stdin.reconfigure(encoding="utf-8", errors="replace")
sys.stdout.reconfigure(encoding="utf-8", newline="\n")


HELP = [
    "help                   this list",
    "exit                   stop tpl",
]


def command(word, args):
    if word == "help":
        print("\n".join(HELP))
    else:
        usage = [line for line in HELP if line.startswith(word + " ")]
        print(f"usage: {usage[0]}" if usage else f"unknown command: {word}. Type help for the list.")


# The prompt: read a line, answer it, again, until exit or the end of the input.
def repl():
    while True:
        try:
            line = input("tpl> " if sys.stdin.isatty() else "")  # a prompt only for a person at a terminal
        except EOFError:  # the input has ended
            break
        word, *args = line.split() or [""]
        if word == "exit":
            break
        if word:
            command(word, args)


repl()
