# tr: a test runner, written from nothing, with no library.
# It runs the tests of every file whose name ends in _check.py. Start it in a folder with: python tr.py
import json
import os
import sys
import traceback

# Read and write UTF-8 with plain line ends on every system, Windows too.
sys.stdout.reconfigure(encoding="utf-8", newline="\n")
tests = []


class Failure(Exception):
    """A failure the runner reports itself, such as expect's: it is shown as its message alone."""


# @test(name) adds the function below it to the list. A test file has test, and the rest, with no import.
def test(name):
    def add(fn):
        tests.append({"name": name, "fn": fn})
        return fn
    return add


# A value as JSON, the same in both languages: "a" with its quotes, and [1,2].
def show(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"), default=repr)


def same(got, want):
    return got == want and isinstance(got, bool) == isinstance(want, bool)  # True is not 1, as in TypeScript


# expect(got).to_be(want) raises a Failure that says what was expected and what came.
class expect:
    def __init__(self, got):
        self.got = got

    def to_be(self, want):
        if not same(self.got, want):
            raise Failure(f"expected {show(want)}, received {show(self.got)}")


# What a test file can use with no import. Each file runs with its own copy of these names.
given = {
    "test": test,
    "expect": expect,
}

# Every file under this folder whose name ends in _check.py, with / between folders, sorted: the same order on every
# machine. Folders whose names start with a dot or with __, such as __pycache__, are skipped.
files = []
for folder, folders, names in os.walk("."):
    folders[:] = [name for name in folders if not name.startswith((".", "__"))]
    files += [os.path.relpath(os.path.join(folder, name)).replace(os.sep, "/") for name in names if name.endswith("_check.py")]
files.sort()

# Print a line under its file's path, which comes once, before the file's first line.
shown = ""


def say(path, line):
    global shown
    if shown != path:
        shown = path
        print(path)
    print("  " + line)


# Where the error came from: the last line of its traceback in the test file, as path:line.
def where(error, path):
    lines = [frame.lineno for frame in traceback.extract_tb(error.__traceback__) if frame.filename == path]
    return f" ({path}:{lines[-1]})" if lines else ""


# Why a test failed, in one line.
def why(error, path):
    return (str(error) if isinstance(error, Failure) else f"{type(error).__name__}: {error}") + where(error, path)


passed = 0
failed = 0

# Load each file: it adds its tests to the list, which then holds that file's tests alone.
for path in files:
    tests.clear()
    with open(path, encoding="utf-8") as source:
        code = source.read()
    exec(compile(code, path, "exec"), dict(given))
    for t in tests:
        failure = ""
        try:
            t["fn"]()
        except Exception as error:
            failure = why(error, path)
        if failure:
            failed += 1
        else:
            passed += 1
        say(path, f"fail {t['name']}: {failure}" if failure else f"pass {t['name']}")

# The counts that are not zero, then an exit code a script or CI can read: 1 when a test failed or none ran.
counts = [count for count in [f"{passed} passed", f"{failed} failed"] if not count.startswith("0 ")]
print(", ".join(counts) or "no tests found")
sys.exit(1 if failed or not passed else 0)
