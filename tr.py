# tr: a test runner, written from nothing, with no library.
# It runs the tests of every file whose name ends in _check.py. Start it in a folder with: python tr.py
import os
import sys

# Read and write UTF-8 with plain line ends on every system, Windows too.
sys.stdout.reconfigure(encoding="utf-8", newline="\n")

# Every file under this folder whose name ends in _check.py, with / between folders, sorted: the same order on every
# machine. Folders whose names start with a dot or with __, such as __pycache__, are skipped.
files = []
for folder, folders, names in os.walk("."):
    folders[:] = [name for name in folders if not name.startswith((".", "__"))]
    files += [os.path.relpath(os.path.join(folder, name)).replace(os.sep, "/") for name in names if name.endswith("_check.py")]
files.sort()
for path in files:
    print(path)
if not files:
    print("no test files found")
