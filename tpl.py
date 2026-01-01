# tpl: a template engine written from nothing, with no library and no template feature of the language.
# It fills a page with data from a JSON file. Start it with: python tpl.py
import sys

# UTF-8 and plain line ends on every system, Windows too.
sys.stdin.reconfigure(encoding="utf-8", errors="replace")
sys.stdout.reconfigure(encoding="utf-8", newline="\n")

print("tpl: started. It does nothing yet.")
