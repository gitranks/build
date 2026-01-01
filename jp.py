# jp: a JSON parser written from nothing, with no library and without the json module that comes with Python.
# Type a line of JSON, such as [1, "two", true], and jp writes back the value it read. Start it with: python jp.py
import sys

# Read and write UTF-8 with plain line ends on every system, Windows too.
sys.stdin.reconfigure(encoding="utf-8")
sys.stdout.reconfigure(encoding="utf-8", newline="\n")


print("jp: started. It does nothing yet.")
