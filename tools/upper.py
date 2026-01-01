# upper: writes what it reads in capitals, each line as soon as it comes. A reader that went away stops it.
import os
import sys

sys.stdin.reconfigure(encoding="utf-8")
sys.stdout.reconfigure(encoding="utf-8", newline="\n")
try:
    for line in sys.stdin:
        sys.stdout.write(line.upper())
        sys.stdout.flush()
except OSError:
    os._exit(0)
