# sheet: a spreadsheet engine, written from nothing, with no library.
# You type a command, such as set B1 =A1*2, and it answers. Start it with: python sheet.py
import sys

# Read and write UTF-8 with plain line ends on every system, Windows too.
sys.stdin.reconfigure(encoding="utf-8")
sys.stdout.reconfigure(encoding="utf-8", newline="\n")
print("sheet: started. It does nothing yet.")
