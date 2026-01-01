# tok: a tokenizer that learns its pieces of text by byte pair encoding, written from nothing, with no library.
# You train it on a text, then encode turns any text into token ids. Start it with: python tok.py
import sys

# Read and write UTF-8 with plain line ends on every system, Windows too.
sys.stdin.reconfigure(encoding="utf-8", errors="replace", newline="\n")
sys.stdout.reconfigure(encoding="utf-8", newline="\n")

print("tok: started. It does nothing yet.")
