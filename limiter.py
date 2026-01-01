# limiter: a rate limiter, written from nothing, with no library.
# You type hit alice, and it answers allowed or denied. Start it with: python limiter.py
import sys

# Read and write UTF-8 with plain line ends on every system, Windows too.
sys.stdin.reconfigure(encoding="utf-8")
sys.stdout.reconfigure(encoding="utf-8", newline="\n")
print("limiter: started. It does nothing yet.")
