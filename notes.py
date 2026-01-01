# notes: search over your own notes, and answers from them, written from nothing, with no library.
# Start it: python3 notes.py on macOS and Linux, python notes.py or py notes.py on Windows. Then type add notes.
import sys

# Read and write UTF-8 with plain line ends on every system, Windows too.
sys.stdin.reconfigure(encoding="utf-8")
sys.stdout.reconfigure(encoding="utf-8", newline="\n")
print("notes: started. It does nothing yet.")
