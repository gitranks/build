# tpl: a template engine written from nothing, with no library and no template feature of the language.
# It fills a page with data from a JSON file. Start it with: python tpl.py
import sys

# UTF-8 and plain line ends on every system, Windows too.
sys.stdin.reconfigure(encoding="utf-8", errors="replace")
sys.stdout.reconfigure(encoding="utf-8", newline="\n")


# A mistake in a page or a file: tpl prints it and waits for the next command.
class TplError(Exception):
    pass


def fail(message):
    raise TplError(message)


def read(file):
    try:
        with open(file, encoding="utf-8", errors="replace", newline="") as f:
            return f.read()
    except (OSError, ValueError):
        fail(f"no file {file}")


HELP = [
    "render <page>          print the page",
    "help                   this list",
    "exit                   stop tpl",
]


def write(text):  # a page, with one line end at its end
    print(text, end="" if text.endswith("\n") else "\n")


def command(word, args):
    if word == "help":
        print("\n".join(HELP))
    elif word == "render" and len(args) == 1:
        write(read(args[0]))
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
        try:
            if word:
                command(word, args)
        except TplError as e:
            print(f"error: {e}")


repl()
