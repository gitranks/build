# The quiet check of a step: it starts jp a few times, each time with lines made from the seed, and prints what jp
# answered. It decides nothing: GitRanks compares the print with what it expects.
import hashlib
import os
import re
import subprocess
import sys
import tempfile
import time

sys.stdout.reconfigure(encoding="utf-8", newline="\n")
step = sys.argv[1] if len(sys.argv) > 1 else ""
n = 1
for ch in sys.argv[2] if len(sys.argv) > 2 else "1":
    n = (n * 31 + ord(ch)) % 2147483647


def pick(options):
    global n
    n = (n * 48271) % 2147483647 or 1
    return options[n % len(options)]


said = []  # each line to print, with the step it is about, or "always"


# A line as the print shows it: a character that does not show, such as a tab, as its code, and a long line cut.
def shown(line):
    text = "".join(f"<U+{ord(ch):04X}>" if ord(ch) < 32 or 0x7F <= ord(ch) <= 0xA0 else ch for ch in line)
    return f"{text[:60]}... ({len(text)} characters)" if len(text) > 100 else text


# What jp printed, 12 lines at most for each case: a jp that prints without end must not flood the check.
def keep(about, out):
    printed = [line for line in (line.rstrip(" \r") for line in out.split("\n")) if line]
    kept = 11 if len(printed) > 12 else 12
    said.extend((about, shown(line)) for line in printed[:kept])
    if len(printed) > kept:
        said.append((about, f"and {len(printed) - kept} more lines"))


# Start jp and send it lines. All the runs together get 20 seconds at most. A crash's line is kept, with each path in
# it cut to its file's name.
deadline = time.monotonic() + 20


def start(lines):
    sent = "".join(line + "\n" for line in lines).encode()
    env = {**os.environ, "PYTHONIOENCODING": "utf-8"}
    # Files, not pipes: a program jp started and left running can not keep the check waiting.
    with tempfile.TemporaryFile() as out, tempfile.TemporaryFile() as err:
        try:
            timeout = max(1, deadline - time.monotonic())
            code = subprocess.run([sys.executable, "jp.py"], input=sent, stdout=out, stderr=err, timeout=timeout, env=env).returncode
        except subprocess.TimeoutExpired:
            code = None
        out.seek(0)
        err.seek(0)
        stdout, stderr = out.read().decode("utf-8", "replace"), err.read().decode("utf-8", "replace")
    # One line at most on how jp ended, so the print stays within 15 lines.
    end = []
    crash = [line for line in stderr.splitlines() if line[:1].isalpha() and "Error" in line.split(":")[0]]
    if code is None:
        end.append(("always", "jp did not stop when its input ended, so the check stopped there"))
    elif crash:
        line = re.sub(r"""(['"])[^'"]*[\\/]([^\\/'"]*)\1""", r"\1\2\1", crash[-1].strip())
        end.append(("always", "jp crashed: " + shown(re.sub(r"(?:[A-Za-z]:)?[\\/]\S*[\\/]([^\\/\s]+)", r"\1", line))))
    elif code != 0:
        end.append(("always", f"jp stopped with code {code}"))
    return stdout, end


# Every case goes to one run of jp, one after another. After each case come an empty line, which ends a value still
# open, and help, whose last line marks where the next case's answers start.
cases = []
MARK = "exit                  stop jp"


def session(about, lines):
    cases.append((about, lines))


session("what-you-will-build", [])
session("read-lines", ["help", "", pick(["[1, 2]", "true", "hello"]), "exit", "help"])
session("true-false-and-null", [pick(["true", "false", "null"]), pick(["True", "NULL", "yes"]), pick(["truex", "nulll", "falsey"])])
session("read-from-a-place", [pick(["truex", "nulll", "falsey"]), pick(["true", "null"]) + " false", pick(["null", "false"])])
session("say-where-it-is-wrong", [pick(["truex", "nulll"]), pick(["True", "[1]", "hello"]), "true false"])
session("skip-whitespace", ["  " + pick(["true", "null"]) + "   ", "\t" + pick(["false", "null"]), pick(["\u00a0true", "true\u00a0"]), "null " + pick(["x", "true"])])
a = pick([7, 42, 1234])
session("whole-numbers", [f"{a}", f"-{pick([3, 50, 999])}", pick(["007", "-01", "00"]), pick(["-", "+5", "12x"]), pick(["12345678901234567890", "-98765432109876543210"]), "-0"])
session("fractions", [pick(["2.50", "0.1", "3.14159"]), "-0.0", pick(["1.", "1.x", "-1."]), pick([".5", "-.5"]), pick(["100.0", "0.0001", "12345678901234567.0"])])
session("exponents", [pick(["1e3", "1E-7", "2.5e+20"]), pick(["1e", "1e+", "1ex"]), pick(["1e400", "-2e999"]), pick(["1e16", "1e-5", "6.02e23"])])
word = pick(["hello", "jp", "Ada"])
session("strings", [f'"{word}"', '"' + pick(["café", "кіт", "😀 ok"]) + '"', '""', '"' + pick(["no end", "half"]), f'"a\t{word}"'])
session("escapes", [f'"say \\"{word}\\""', '"one\\ntwo"', '"a\\/b\\\\c"', '"bad \\' + pick(["x", "a", "0"]) + '"'])
session("unicode-escapes", ['"caf\\u00' + pick(["e9", "E9"]) + '"', '"\\ud83d\\ude' + pick(["00", "0d", "4b"]) + '"', '"\\u12' + pick(["g4", '"', "z"]) + '"', '"\\ud83d' + pick(["", "x", "\\u0041"]) + '"', '"\\ude00"', '"\\u0001"'])
session("arrays", [f'[{a}, "{word}", true]', "[ ]", "[[1, 2], [" + pick(["3", "[]", "null"]) + "]]", "[1, 2" + pick([",", ", ,"]) + "]", "[1 " + pick(["2", "true"]) + "]", "["])
session("objects", [f'{{"name": "{word}", "age": {a}}}', "{}", '{"b": 1, "' + pick(["2", "a", "10"]) + '": [true]}', "{" + pick(["name", "'name'", "1"]) + ": 1}", '{"a" 1}', '{"a": 1,}'])
key = pick(["a", "id", "name"])
session("refuse-duplicate-keys", [f'{{"{key}": 1, "{key}": 2}}', f'{{"x": {{"{key}": 1}}, "y": {{"{key}": 2}}}}', '{"é": 1, "\\u00' + pick(["e9", "E9"]) + '": 2}'])
session("pretty-print", [f'pretty {{"name": "{word}", "langs": ["en", "' + pick(["fr", "uk", "ja"]) + '"], "x": {}}', "pretty " + pick(["[]", "42", '"one"'])])
session("values-over-many-lines", ["[1,", f"  {a}]", '{"a":', "  1,", '  "b" ' + pick(["2", "true"]) + "}", "[", "", pick(["true", "null"])])
session("point-at-the-error", [f"[1, 2,, {a}]", '{"text": "' + "abcdefghij" * pick([4, 5, 6]) + '", "n": 1 2}', f'{{"emoji": "😀", "{word}" {a}}}'])
session("limit-the-depth", ["deep 100", "deep 101", f"deep {pick([5000, 100000, 1000000])}", pick(["deep 0", "deep many"]), "9" * pick([101, 150, 400])])
session("choose-the-parser", ["mode", "mode stack", f'"{word}"', f"{a} " + pick(["x", "1"]), "[1]", "mode " + pick(["fast", "loop"]), "mode recursive", "[1]"])
session("arrays-on-a-stack", ["mode stack", f'[1, [{a}, "{word}"], []]', "[1, 2" + pick([",", " 3"]) + "]", '{"a": 1}', f"deep {pick([101, 500, 5000])}"])
session("objects-on-a-stack", ["mode stack", f'{{"{key}": [1, {{"b": {a}}}], "c": {{}}}}', f'{{"{key}": 1, "{key}": 2}}', f'{{"{key}" 1}}', '{"a": 1,}'])
session("watch-the-stack", ["events " + pick(['"x"', "null", "[]"]), "mode recursive", f'events {{"{key}": [{a}, true]}}'])
levels = pick([20000, 30000, 50000])
session("write-without-recursion", ["mode stack", f'pretty {{"{key}": [1, {{"b": []}}]}}', "[" * levels + f"{a}" + "]" * levels])
session("a-limit-of-our-own", ["mode stack", "deep 100000", f"deep {pick([100001, 250000, 1000000])}", "mode recursive", "deep 100000"])

help_lines = []  # the lines help prints, taken off the end of each case's answers
stop = False
# exit stops jp, so its case has a run of its own. It starts with help, which gives the lines help prints.
exit_about, exit_lines = cases.pop(1)  # the case of read-lines
said.append((exit_about, "sent: " + " | ".join(shown(line) for line in exit_lines)))
first_out, first_end = start(exit_lines)
keep(exit_about, first_out)
said.extend(first_end)
stop = len(first_end) > 0
help_lines = first_out.split("\n")[: first_out.split("\n").index(MARK) + 1] if MARK in first_out.split("\n") else []
run_out, run_end = ("", []) if stop else start([line for _, lines in cases for line in lines + ["", "help"]])
answers = run_out.split("\n")
for about, lines in cases:
    said.append((about, "sent: " + (" | ".join(shown(line) for line in lines) or "nothing")))
    at = answers.index(MARK) + 1 if MARK in answers else len(answers)
    part, answers = answers[:at], answers[at:]
    helped = help_lines and part[-len(help_lines) :] == help_lines
    keep(about, "\n".join(part[: -len(help_lines)] if helped else part))
said.extend(run_end)
# A \u code on a sent line is shown as \u+ and its four hex digits: copied into a message, \u00e9 could turn into é.
said = [(about, re.sub(r"\\u(?=[0-9a-fA-F]{4})", r"\\u+", line) if line.startswith("sent: ") else line) for about, line in said]
# Ten or more of one character in a row, such as [[[[ or 9999, is shown as the character, × and how many: a long run
# is easy to miscount when the print is copied.
said = [(about, re.sub(r"(\S)\1{9,}", lambda run: f"{run.group(1)}×{len(run.group(0))}", line)) for about, line in said]

# What this step adds is printed whole. Every other line goes into one line with a fingerprint (a hash), so the
# print stays short. With --all, every line is printed, after a first line that says this print is only to look at.
every = sys.argv[3:4] == ["--all"]
shown_lines = [text for about, text in said if every or about in ("always", step)]
other = [text for about, text in said if not (every or about in ("always", step))]
if every:
    print("all lines, printed with --all: never send this print, send the one without --all")
for text in shown_lines:
    print(text)
if other:
    digest = hashlib.sha256("\n".join(other).encode()).hexdigest()[:8]
    print(f"{len(other)} more lines (earlier steps' answers and the logs), fingerprint {digest}: to see them, add --all at the end of the check command")
