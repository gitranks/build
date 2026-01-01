# minish: a small command shell, written from nothing, with no library.
# You type a command, such as echo hello, and it runs it. Start it with: python minish.py
import os
import re
import subprocess
import sys

# Read and write UTF-8 with plain line ends on every system, Windows too. Each line goes out as soon as it ends.
sys.stdin.reconfigure(encoding="utf-8")
sys.stdout.reconfigure(encoding="utf-8", newline="\n", line_buffering=True)
sys.stderr.reconfigure(encoding="utf-8", newline="\n")

# The shell's variables. Each one goes to the programs it starts. $PY is the runtime that runs minish.
VARS = {**os.environ, "PY": sys.executable}

status = 0  # the exit code of the last command: $?


# Write a message on the error stream and give back the exit code that goes with it.
def fail(message, code, err=sys.stderr.write):
    err(f"minish: {message}\n")
    return code


OPS = ["&&", "||", ">>", "2>", ";", "|", ">", "<"]


# Read one pipeline from the line, from position i, up to ; && || or the end.
# Variables are read now, so $? is the code of the command just before.
def read(line, i=0):
    pipeline = [{"words": []}]
    word, has, quote = "", False, ""
    target = ""  # the sign the next word is the file of
    pattern, wild = "", False  # the word as a pattern, and whether it has a * or ? out of quotes
    def add(text, star=False):
        nonlocal word, has, pattern, wild
        word += text
        pattern += (".*" if text == "*" else ".") if star else re.escape(text)
        wild = wild or star
        has = True
    def end():
        nonlocal word, has, target, pattern, wild
        if not has:
            return
        command = pipeline[-1]
        if not target and not command["words"] and not word:
            raise ValueError("a command's name can not be empty")
        names = sorted(name for name in os.listdir(".") if not name.startswith(".") and re.fullmatch(pattern, name, re.S)) if wild else []
        if target in (">", ">>"):
            command.update(output=word, append=target == ">>")
        elif target == "<":
            command["input"] = word
        elif target == "2>":
            command["errors"] = word
        else:
            command["words"] += names or [word]
        word, has, target, pattern, wild = "", False, "", "", False
    while i < len(line):
        c = line[i]
        op = None if quote else next((o for o in OPS if line.startswith(o, i) and (o != "2>" or not has)), None)
        if c == quote:
            quote = ""
        elif quote == "'":
            add(c)
        elif c == "\\" and (not quote or line[i + 1 : i + 2] in ('"', "\\", "$")):
            i += 1
            add(line[i : i + 1] or "\\")
        elif c == "$":
            found = re.match(r"\?|[A-Za-z_][A-Za-z0-9_]*", line[i + 1 :])
            name = found.group() if found else ""
            value = str(status) if name == "?" else VARS.get(name, "") if name else "$"
            if value:
                add(value)
            i += len(name)
        elif quote:
            add(c)
        elif c in "'\"":
            quote, has = c, True
        elif c in " \t":
            end()
        elif op:
            end()
            if target:
                raise ValueError(f"a file name is missing after {target}")
            i += len(op) - 1
            if op in (";", "&&", "||"):
                return pipeline, op, i + 1
            if op == "|":
                pipeline.append({"words": []})
            else:
                target = op
        else:
            add(c, c in "*?")
        i += 1
    if quote:
        raise ValueError("a quote is not closed")
    end()
    if target:
        raise ValueError(f"a file name is missing after {target}")
    return pipeline, "", len(line)


# The commands minish runs itself. They write through out and err, so > and | work for them too.
def echo(args, out, err):
    out(" ".join(args) + "\n")
    return 0


def exit_(args, out, err):
    if args and not re.fullmatch(r"[0-9]+", args[0]):
        return fail(f"exit: not a number: {args[0]}", 2, err)
    sys.exit(int(args[0]) % 256 if args else status)


def export(args, out, err):
    for arg in args:
        found = re.fullmatch(r"([A-Za-z_][A-Za-z0-9_]*)=(.*)", arg, re.S)
        if not found:
            return fail(f"export: not NAME=value: {arg}", 2, err)
        VARS[found.group(1)] = found.group(2)
    return 0


# cd must be a builtin: a program it started would change its own folder, not minish's.
def cd(args, out, err):
    try:
        os.chdir(args[0] if args else os.path.expanduser("~"))
        return 0
    except OSError:
        return fail(f"cd: no such folder: {args[0] if args else '~'}", 1, err)


def pwd(args, out, err):
    out(os.getcwd() + "\n")
    return 0


BUILTINS = {"echo": echo, "exit": exit_, "export": export, "cd": cd, "pwd": pwd}


# Start one command: a builtin runs inside minish, any other as a program of its own. It gives back the program, or
# the builtin's exit code, and its output: a pipe, unless it is last. It reads incoming, or else the keyboard.
def start(command, incoming, last):
    name, args = command["words"][0], command["words"][1:]
    files = {}
    try:
        if "input" in command:
            files["in"] = open(command["input"], "rb")
        if "output" in command:
            files["out"] = open(command["output"], "ab" if command.get("append") else "wb")
        if "errors" in command:
            files["err"] = open(command["errors"], "wb")
    except OSError as error:
        for file in files.values():
            file.close()
        if incoming is not None and not isinstance(incoming, str):
            incoming.close()  # nobody reads it now: close it, so the writer stops
        return fail(f"cannot open {error.filename}", 1), ""

    def to(file, other):
        return (lambda text: file.write(text.encode())) if file else other

    err = to(files.get("err"), sys.stderr.write)
    output = ""
    if name in BUILTINS:
        if incoming is not None and not isinstance(incoming, str):
            incoming.close()  # a builtin reads nothing: close the pipe, so the writer stops
        text = []
        child = BUILTINS[name](args, to(files.get("out"), sys.stdout.write if last else text.append), err)
        output = "".join(text)
    else:
        stdin = files.get("in") or (subprocess.PIPE if isinstance(incoming, str) else incoming)
        try:
            child = subprocess.Popen([name, *args], env=VARS, stdin=stdin, stdout=files.get("out") or (None if last else subprocess.PIPE), stderr=files.get("err"))
            output = child.stdout
        except FileNotFoundError:
            child = fail(f"{name}: command not found", 127, err)
        except OSError:
            child = fail(f"{name}: cannot run it", 126, err)
        # The pipe is the program's now. Closing minish's end of it lets the writer stop when the reader stops.
        if incoming is not None and not isinstance(incoming, str):
            incoming.close()
        if isinstance(incoming, str) and not isinstance(child, int) and child.stdin:
            try:
                child.stdin.write(incoming.encode())
                child.stdin.close()
            except OSError:
                pass  # the program stopped without reading it
    for file in files.values():
        file.close()
    return child, output


# Run the commands of a pipeline side by side, each one's output going into the next one's input as it comes.
def run(pipeline):
    if any(not command["words"] for command in pipeline):
        return fail("a command is missing", 2) if len(pipeline) > 1 else status
    started, incoming = [], None
    for n, command in enumerate(pipeline):
        child, incoming = start(command, incoming, n == len(pipeline) - 1)
        started.append(child)
    codes = [child if isinstance(child, int) else child.wait() for child in started]
    return codes[-1]


# Run a line: each pipeline in turn. After && the next one runs only if the last code was 0, after || only if not.
def run_line(line):
    global status
    op, i = ";", 0
    while i < len(line):
        try:
            pipeline, next_op, i = read(line, i)
        except ValueError as error:
            status = fail(str(error), 2)
            return
        skip = (op == "&&" and status != 0) or (op == "||" and status == 0)
        if not skip:
            status = run(pipeline)
        op = next_op


# Read a line, run it, and again. The prompt $ shows only when a person types at a terminal.
while True:
    if sys.stdin.isatty():
        print("$ ", end="", flush=True)
    line = sys.stdin.readline()
    if not line:
        break
    run_line(line.rstrip("\n"))
sys.exit(status)
