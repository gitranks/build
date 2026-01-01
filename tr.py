# tr: a test runner, written from nothing, with no library.
# It runs the tests of every file whose name ends in _check.py. Start it in a folder with: python tr.py
import sys

# Read and write UTF-8 with plain line ends on every system, Windows too.
sys.stdout.reconfigure(encoding="utf-8", newline="\n")
print("tr: started. It finds no tests yet.")
