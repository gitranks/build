# tr: a test runner, written from nothing, with no library.
# It runs the tests of every file whose name ends in _check.py. Start it in a folder with: python tr.py
import os
import sys

# Read and write UTF-8 with plain line ends on every system, Windows too.
sys.stdout.reconfigure(encoding="utf-8", newline="\n")
tests = []


# @test(name) adds the function below it to the list. A test file has test, and the rest, with no import.
def test(name):
    def add(fn):
        tests.append({"name": name, "fn": fn})
        return fn
    return add


# What a test file can use with no import. Each file runs with its own copy of these names.
given = {
    "test": test,
}

# Every file under this folder whose name ends in _check.py, with / between folders, sorted: the same order on every
# machine. Folders whose names start with a dot or with __, such as __pycache__, are skipped.
files = []
for folder, folders, names in os.walk("."):
    folders[:] = [name for name in folders if not name.startswith((".", "__"))]
    files += [os.path.relpath(os.path.join(folder, name)).replace(os.sep, "/") for name in names if name.endswith("_check.py")]
files.sort()
if not files:
    print("no test files found")

# Print a line under its file's path, which comes once, before the file's first line.
shown = ""


def say(path, line):
    global shown
    if shown != path:
        shown = path
        print(path)
    print("  " + line)


# Why a test failed, in one line.
def why(error):
    return f"{type(error).__name__}: {error}"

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
            failure = why(error)
        say(path, f"fail {t['name']}: {failure}" if failure else f"pass {t['name']}")
