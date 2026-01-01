# chat: a chat client for a model, written from nothing. Start it: python3 chat.py (py chat.py on Windows)
import sys

# Read and write UTF-8 with plain line ends on every system, Windows too.
sys.stdin.reconfigure(encoding="utf-8")
sys.stdout.reconfigure(encoding="utf-8", newline="\n")
print("chat: started. It does nothing yet.")
