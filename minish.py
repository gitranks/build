# minish: a small command shell, written from nothing, with no library.
# You type a command, such as echo hello, and it runs it. Start it with: python minish.py
import sys

# Read and write UTF-8 with plain line ends on every system, Windows too. Each line goes out as soon as it ends.
sys.stdin.reconfigure(encoding="utf-8")
sys.stdout.reconfigure(encoding="utf-8", newline="\n", line_buffering=True)
sys.stderr.reconfigure(encoding="utf-8", newline="\n")
print("minish: started. It runs no command yet.")
