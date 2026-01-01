# jp: a JSON parser written from nothing, with no library and without the json module that comes with Python.
# Type a line of JSON, such as [1, "two", true], and jp writes back the value it read. Start it with: python jp.py
import sys

# Read and write UTF-8 with plain line ends on every system, Windows too.
sys.stdin.reconfigure(encoding="utf-8")
sys.stdout.reconfigure(encoding="utf-8", newline="\n")


# A mistake in the JSON jp reads: what is wrong, and where it is in the text.
class JsonError(Exception):
    pass


LITERALS = [("true", True), ("false", False), ("null", None)]


# Reads one JSON text by recursive descent: one method for each kind of value, and value() picks which.
class Parser:
    def __init__(self, text):
        self.text = text
        self.pos = 0  # where the parser is in the text

    def at(self):
        return self.text[self.pos : self.pos + 1]  # the character at pos, or "" at the end

    # The whole text is one value, with nothing after it.
    def parse(self):
        value = self.value()
        if self.pos < len(self.text):
            raise JsonError("expected the end")
        return value

    def value(self):
        for word, value in LITERALS:
            if self.text.startswith(word, self.pos):
                self.pos += len(word)
                return value
        raise JsonError("expected a value")


# The value as JSON again, on one line and with no spaces: parse it, and the same value comes back.
def write(value):
    if value is None:
        return "null"
    return "true" if value else "false"


# Read a text, and say what value it holds or what is wrong with it.
def answer(text):
    try:
        print(write(Parser(text).parse()))
    except JsonError as error:
        print(f"error: {error}")


HELP = [
    "<json>                read a JSON value and write it back on one line",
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
            answer(line)


repl()
