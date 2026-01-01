# minish: a small command shell, written from nothing, with no library.
# You type a command, such as echo hello, and it runs it. Start it with: python minish.py
import os
import re
import sys

# Read and write UTF-8 with plain line ends on every system, Windows too. Each line goes out as soon as it ends.
sys.stdin.reconfigure(encoding="utf-8")
sys.stdout.reconfigure(encoding="utf-8", newline="\n", line_buffering=True)
sys.stderr.reconfigure(encoding="utf-8", newline="\n")

# The shell's variables. Each one goes to the programs it starts. $PY is the runtime that runs minish.
VARS = {**os.environ, "PY": sys.executable}

status = 0  # the exit code of the last command


# Write a message on the error stream and give back the exit code that goes with it.
def fail(message, code, err=sys.stderr.write):
    err(f"minish: {message}\n")
    return code


# Read a command's words from the line. A space ends a word; quotes and \ keep what they hold as it is.
def read(line, i=0):
    words, word, has, quote = [], "", False, ""
    def add(text):
        nonlocal word, has
        word += text
        has = True
    def end():
        nonlocal word, has
        if not has:
            return
        words.append(word)
        word, has = "", False
    while i < len(line):
        c = line[i]
        if c == quote:
            quote = ""
        elif quote == "'":
            add(c)
        elif c == "\\" and (not quote or line[i + 1 : i + 2] in ('"', "\\", "$")):
            i += 1
            add(line[i : i + 1] or "\\")
        elif c == "$":
            found = re.match(r"[A-Za-z_][A-Za-z0-9_]*", line[i + 1 :])
            name = found.group() if found else ""
            value = VARS.get(name, "") if name else "$"
            if value:
                add(value)
            i += len(name)
        elif quote:
            add(c)
        elif c in "'\"":
            quote, has = c, True
        elif c in " \t":
            end()
        else:
            add(c)
        i += 1
    if quote:
        raise ValueError("a quote is not closed")
    end()
    return words


# The commands minish runs itself. They write through out and err: the screen, for now.
def echo(args, out, err):
    out(" ".join(args) + "\n")
    return 0


def exit_(args, out, err):
    sys.exit(status)


def export(args, out, err):
    for arg in args:
        found = re.fullmatch(r"([A-Za-z_][A-Za-z0-9_]*)=(.*)", arg, re.S)
        if not found:
            return fail(f"export: not NAME=value: {arg}", 2, err)
        VARS[found.group(1)] = found.group(2)
    return 0


BUILTINS = {"echo": echo, "exit": exit_, "export": export}


# Read the line's words, then run the command the first word names.
def run_line(line):
    global status
    try:
        words = read(line)
    except ValueError as error:
        status = fail(str(error), 2)
        return
    if not words:
        return
    if words[0] in BUILTINS:
        status = BUILTINS[words[0]](words[1:], sys.stdout.write, sys.stderr.write)
    else:
        status = fail(f"{words[0]}: command not found", 127)


# Read a line, run it, and again. The prompt $ shows only when a person types at a terminal.
while True:
    if sys.stdin.isatty():
        print("$ ", end="", flush=True)
    line = sys.stdin.readline()
    if not line:
        break
    run_line(line.rstrip("\n"))
sys.exit(status)
