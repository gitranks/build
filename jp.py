# jp: a JSON parser written from nothing, with no library and without the json module that comes with Python.
# Type a line of JSON, such as [1, "two", true], and jp writes back the value it read. Start it with: python jp.py
import re
import sys
from types import SimpleNamespace as Open  # an array or object being read: Open(value=[], close="]")

# Read and write UTF-8 with plain line ends on every system, Windows too.
sys.stdin.reconfigure(encoding="utf-8")
sys.stdout.reconfigure(encoding="utf-8", newline="\n")

MAX_DEPTH = 100  # arrays and objects inside each other
MAX_NUMBER = 100  # characters in one number


# A mistake in the JSON jp reads: what is wrong, and where it is in the text.
class JsonError(Exception):
    def __init__(self, message, pos):
        super().__init__(message)
        self.pos = pos


# What jp found where it stopped: a character in quotes, the code of one that does not show, or the end.
def found(text, pos):
    if pos >= len(text):
        return "the end"
    if 32 < ord(text[pos]) < 127:
        return f"'{text[pos]}'"
    return f"U+{ord(text[pos]):04X}"


LITERALS = [("true", True), ("false", False), ("null", None)]
ESCAPES = {'"': '"', "\\": "\\", "/": "/", "b": "\b", "f": "\f", "n": "\n", "r": "\r", "t": "\t"}


def is_digit(ch):
    return ch != "" and "0" <= ch <= "9"  # only these ten: not "²" or "٣", which Python's isdigit() takes


# Reads one JSON text by recursive descent: one method for each kind of value, and value() picks which.
class Parser:
    def __init__(self, text):
        self.text = text
        self.pos = 0  # where the parser is in the text
        self.depth = 0  # the arrays and objects open around pos

    def at(self):
        return self.text[self.pos : self.pos + 1]  # the character at pos, or "" at the end

    def fail(self, expected):
        raise JsonError(f"expected {expected}, found {found(self.text, self.pos)}", self.pos)

    # The whole text is one value, with nothing after it.
    def parse(self):
        value = self.value()
        self.space()
        if self.pos < len(self.text):
            self.fail("the end")
        return value

    # JSON's whitespace is these four characters and no other.
    def space(self):
        while self.at() != "" and self.at() in " \t\n\r":
            self.pos += 1

    def value(self):
        self.space()
        if self.at() == "[":
            return self.array()
        if self.at() == "{":
            return self.object()
        return self.scalar()

    # A value that holds no other value: a string, a number, true, false or null.
    def scalar(self):
        if self.at() == '"':
            return self.string()
        if self.at() == "-" or is_digit(self.at()):
            return self.number()
        for word, value in LITERALS:
            if self.text.startswith(word, self.pos):
                self.pos += len(word)
                return value
        self.fail("a value")

    def digits(self):
        if not is_digit(self.at()):
            self.fail("a digit")
        while is_digit(self.at()):
            self.pos += 1

    # -? (0 | 1-9 digits*) (. digits)? ((e | E) (+ | -)? digits)?
    def number(self):
        start = self.pos
        if self.at() == "-":
            self.pos += 1
        if self.at() == "0":
            self.pos += 1
            if is_digit(self.at()):
                raise JsonError("a number can not start with 0 and another digit", self.pos)
        else:
            self.digits()
        is_float = False
        if self.at() == ".":
            self.pos += 1
            self.digits()
            is_float = True
        if self.at() in ("e", "E"):
            self.pos += 1
            if self.at() in ("+", "-"):
                self.pos += 1
            self.digits()
            is_float = True
        text = self.text[start : self.pos]
        if len(text) > MAX_NUMBER:
            raise JsonError(f"number too long: more than {MAX_NUMBER} characters", start)
        if not is_float:
            return int(text)
        if float(text) in (float("inf"), float("-inf")):
            raise JsonError("number too big for a float", start)
        return float(text)

    def string(self):
        self.pos += 1  # the opening "
        out = ""
        while self.at() != '"':
            ch = self.at()
            if ch == "" or ch < " ":
                self.fail('a character or " to end the string')
            if ch == "\\":
                out += self.escape()
            else:
                out += ch
                self.pos += 1
        self.pos += 1
        return out

    def escape(self):
        self.pos += 1  # the \
        ch = self.at()
        if ch == "u":
            return self.unicode()
        if ch == "" or ch not in ESCAPES:
            self.fail('an escape: one of " \\ / b f n r t u')
        self.pos += 1
        return ESCAPES[ch]

    # Four hex digits after \u: a code from 0000 to ffff.
    def hex(self):
        self.pos += 1  # the u
        for _ in range(4):
            if self.at() == "" or self.at() not in "0123456789abcdefABCDEF":
                self.fail("a hex digit")
            self.pos += 1
        return int(self.text[self.pos - 4 : self.pos], 16)

    # A character past ffff, such as an emoji, is written as two codes, a high surrogate and a low one.
    def unicode(self):
        start = self.pos - 1
        code = self.hex()
        name = f"\\u{code:04x}"
        if 0xDC00 <= code <= 0xDFFF:
            raise JsonError(f"{name} is a low surrogate with no high one before it", start)
        if not 0xD800 <= code <= 0xDBFF:
            return chr(code)
        if not self.text.startswith("\\u", self.pos):
            self.fail(f"\\u and a low surrogate after {name}")
        self.pos += 1
        low = self.hex()
        if not 0xDC00 <= low <= 0xDFFF:
            raise JsonError(f"expected a low surrogate after {name}", self.pos - 6)
        return chr(0x10000 + (code - 0xD800) * 0x400 + (low - 0xDC00))

    # The items of an array or the members of an object: read one, then a comma and another, up to the close.
    def commas(self, close, read):
        self.depth += 1
        if self.depth > MAX_DEPTH:
            raise JsonError(f"too deep: more than {MAX_DEPTH} arrays and objects inside each other", self.pos)
        self.pos += 1  # the [ or {
        self.space()
        if self.at() != close:
            while True:
                read()
                self.space()
                if self.at() == close:
                    break
                if self.at() != ",":
                    self.fail(", or " + close)
                self.pos += 1
        self.pos += 1
        self.depth -= 1

    def array(self):
        items = []
        self.commas("]", lambda: items.append(self.value()))
        return items

    # A key and its :. A key that is there already is refused: parsers differ on which one wins.
    def key(self, members):
        self.space()
        if self.at() != '"':
            self.fail("a key in double quotes")
        start = self.pos
        key = self.string()
        if key in members:
            raise JsonError(f"duplicate key {write_string(key)}", start)
        self.space()
        if self.at() != ":":
            self.fail(": after the key")
        self.pos += 1
        return key

    def object(self):
        members = {}  # a dict keeps its keys in the order they came

        def member():
            key = self.key(members)
            members[key] = self.value()

        self.commas("}", member)
        return members


# A float written the same way in both languages: Python's own repr already writes the shortest digits that read
# back as the same float, with .0 on a whole one, and an exponent when it is under 0.0001 or has more than 16
# digits before the point.
def write_float(x):
    return repr(x)


SHORT = {'"': '\\"', "\\": "\\\\", "\b": "\\b", "\f": "\\f", "\n": "\\n", "\r": "\\r", "\t": "\\t"}


# A string in double quotes, with an escape for each character JSON does not take as it is.
def write_string(text):
    out = '"'
    for ch in text:
        out += SHORT.get(ch) or (f"\\u{ord(ch):04x}" if ch < " " else ch)
    return out + '"'


# The value as JSON again, on one line and with no spaces: parse it, and the same value comes back.
def write(value):
    if value is None:
        return "null"
    if value is True or value is False:  # before int: in Python, True is an int too
        return "true" if value else "false"
    if isinstance(value, int):
        return str(value)
    if isinstance(value, float):
        return write_float(value)
    if isinstance(value, str):
        return write_string(value)
    if isinstance(value, list):
        return "[" + ",".join(write(item) for item in value) + "]"
    if isinstance(value, dict):
        return "{" + ",".join(write_string(key) + ":" + write(item) for key, item in value.items()) + "}"


# The same, over many lines: each array item and each key on a line of its own, two spaces in for each level.
def pretty(value, indent=""):
    inner = indent + "  "
    if isinstance(value, list) and value:
        return "[\n" + ",\n".join(inner + pretty(item, inner) for item in value) + "\n" + indent + "]"
    if isinstance(value, dict) and value:
        lines = [f"{inner}{write_string(key)}: {pretty(item, inner)}" for key, item in value.items()]
        return "{\n" + ",\n".join(lines) + "\n" + indent + "}"
    return write(value)


# The stack parser: the same grammar with no recursion. Each array or object being read waits on a stack of our
# own, so how deep a text may go is not set by the size of the language's call stack.
mode = "recursive"  # which parser reads the text: recursive or stack


def parse_with_stack(parser, event=lambda text: None):
    stack = []  # the arrays and objects open, the innermost last
    while True:
        parser.space()
        ch = parser.at()
        if ch in ("[", "{"):
            if len(stack) == MAX_STACK:
                raise JsonError(f"too deep: more than {MAX_STACK} arrays and objects inside each other", parser.pos)
            top = Open(value=[], close="]") if ch == "[" else Open(value={}, close="}", key="")
            event(ch)
            parser.pos += 1
            parser.space()
            if parser.at() != top.close:
                stack.append(top)
                parser.depth = len(stack)
                if top.close == "}":
                    top.key = parser.key(top.value)
                    event("key " + write_string(top.key))
                continue
            parser.pos += 1
            event(top.close)
            value = top.value
        else:
            value = parser.scalar()
            event(write(value))
        # A value is read: it goes into the array or object on top of the stack, and each one that ends there is closed.
        while True:
            if not stack:
                parser.space()
                if parser.pos < len(parser.text):
                    parser.fail("the end")
                return value
            top = stack[-1]
            if top.close == "}":
                top.value[top.key] = value
            else:
                top.value.append(value)
            parser.space()
            if parser.at() == ",":
                parser.pos += 1
                if top.close == "}":
                    top.key = parser.key(top.value)
                    event("key " + write_string(top.key))
                break
            if parser.at() != top.close:
                parser.fail(", or " + top.close)
            parser.pos += 1
            stack.pop()
            parser.depth = len(stack)
            value = top.value
            event(top.close)


MAX_STACK = 100000  # arrays and objects inside each other, for the stack parser: a limit we choose


# write and pretty with no recursion: a list of work to do, where a string is text to add and a pair is a value
# to write at an indent. An array or object puts its parts on the list, the last one first, so the first comes off.
def write_with_stack(value, many):
    out = []
    work = [(value, "")]
    while work:
        part = work.pop()
        if isinstance(part, str):
            out.append(part)
            continue
        item, indent = part
        inner = indent + "  " if many else ""
        line = "\n" if many else ""
        entries = []
        if isinstance(item, list):
            entries = [("", v) for v in item]
        if isinstance(item, dict):
            entries = [(write_string(k) + (": " if many else ":"), v) for k, v in item.items()]
        if not entries:
            out.append(write(item))
            continue
        out.append("[" if isinstance(item, list) else "{")
        work.append(line + indent + ("]" if isinstance(item, list) else "}"))
        for i in range(len(entries) - 1, -1, -1):
            work += [(entries[i][1], inner), ("," if i else "") + line + inner + entries[i][0]]
    return "".join(out)


# Where the error is, and what is wrong there.
def report(text, error):
    before = text[: error.pos]
    line = before.count("\n") + 1
    column = len(before) - (before.rfind("\n") + 1) + 1  # a column counts characters: an emoji is one
    print(f"error at line {line}, column {column}: {error}")
    # The line itself, cut to 30 characters on each side of the error, and a ^ under the place.
    chars = "".join(" " if ch < " " else ch for ch in text.split("\n")[line - 1])
    start = max(0, column - 31)
    print("  " + chars[start : column + 30])
    print("  " + " " * (column - 1 - start) + "^")


# Read a text, and say what value it holds or what is wrong with it. Returns False when an array or object is
# still open at the end of the text, and more lines may end it.
def answer(text, how, more):
    parser = Parser(text)
    try:
        events = print if how == "events" else None
        value = parse_with_stack(parser, events or (lambda text: None)) if mode == "stack" or events else parser.parse()  # events come from the stack parser
        print(write_with_stack(value, how == "pretty") if mode == "stack" or how == "events" else pretty(value) if how == "pretty" else write(value))
    except JsonError as error:
        if more and how != "events" and parser.depth > 0 and error.pos == len(text):  # events reads one line
            return False
        report(text, error)
    return True


# deep 3 reads [[[]]]: a quick way to try the limit.
def deep(rest):
    if not re.fullmatch(r"[1-9][0-9]{0,6}", rest) or int(rest) > 1000000:
        print("usage: deep <n>, with n from 1 to 1000000")
        return
    parser = Parser("[" * int(rest) + "]" * int(rest))
    try:
        parse_with_stack(parser) if mode == "stack" else parser.parse()
        print(f"read {rest} arrays inside each other")
    except JsonError as error:
        report(parser.text, error)


HELP = [
    "<json>                read a JSON value and write it back on one line",
    "pretty <json>         write it back over many lines",
    "deep <n>              read n arrays inside each other",
    "mode stack|recursive  which parser reads: with a stack, or by recursion",
    "events <json>         what the stack parser sees, one line each",
    "help                  this list",
    "exit                  stop jp",
]


# A command, such as help: True when the line was one.
def command(word, rest):
    global mode
    if word == "help":
        print("\n".join(HELP))
    elif word == "deep":
        deep(rest)
    elif word == "mode":
        mode = rest if rest in ("stack", "recursive") else mode
        print(f"mode: {mode}")
    else:
        return False
    return True


# The prompt: read a line, answer it, and again, until exit or the end of the input.
# A line that leaves an array or object open waits for more lines, and an empty line ends it.
def repl():
    pending = ""  # the lines of a value not ended yet
    how = "show"
    while True:
        try:
            line = input(("...> " if pending else "jp> ") if sys.stdin.isatty() else "")
        except EOFError:  # the input has ended
            break
        word = line.split()[0] if line.split() else ""
        rest = line.strip()[len(word) :].strip()
        if not pending and word == "exit":
            break
        if not pending and (not word or command(word, rest)):
            continue
        if not pending:
            how = word if word in ("pretty", "events") else "show"
        text = pending + "\n" + line if pending else line if how == "show" else rest
        pending = "" if answer(text, how, line.strip() != "") else text


repl()
