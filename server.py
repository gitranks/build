# server: a model server that batches requests, written from nothing, with no library.
# Callers send requests, and a slow stand-in model writes each reply a token at a time. Start it with: python server.py
import sys

# Read and write UTF-8 with plain line ends on every system, Windows too.
sys.stdin.reconfigure(encoding="utf-8")
sys.stdout.reconfigure(encoding="utf-8", newline="\n")
print("server: started. It does nothing yet.")
