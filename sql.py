# sql: a small SQL database, written from nothing, with no library.
# You type a statement, such as SELECT * FROM people, and it answers. Start it with: python sql.py
import sys

# Read and write UTF-8 with plain line ends on every system, Windows too.
sys.stdin.reconfigure(encoding="utf-8")
sys.stdout.reconfigure(encoding="utf-8", newline="\n")
print("sql: ready. It knows no statement yet, and .exit stops it.")
while True:
    try:
        # The prompt shows only at a terminal, not when another program sends the statements.
        line = input("sql> " if sys.stdin.isatty() else "").strip()
    except EOFError:  # the input has ended
        break
    if line == ".exit":
        break
    if line:
        print(f"sql does not know {line.split(' ')[0]} yet.")
