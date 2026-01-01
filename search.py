# search: a search engine over a folder of text files, with no library.
# Type index docs, then search fox. Start it with: python search.py
import sys

# Read and write UTF-8 with plain line ends on every system, Windows too.
sys.stdin.reconfigure(encoding="utf-8")
sys.stdout.reconfigure(encoding="utf-8", newline="\n")
print("search: started. It does nothing yet.")
