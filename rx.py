# rx: a regex engine, written from nothing, with no library and no re.
# You type match a*b aaab, and it answers where the pattern matched. Start it with: python rx.py
import sys

# Read and write UTF-8 with plain line ends on every system, Windows too.
sys.stdin.reconfigure(encoding="utf-8")
sys.stdout.reconfigure(encoding="utf-8", newline="\n")

print("rx: started. It does nothing yet.")
