# sql: a small SQL database, written from nothing, with no library.
# You type a statement, such as SELECT * FROM people, and it answers. Start it with: python sql.py
import sys

# Read and write UTF-8 with plain line ends on every system, Windows too.
sys.stdin.reconfigure(encoding="utf-8")
sys.stdout.reconfigure(encoding="utf-8", newline="\n")

# What sql knows, as .help shows it.
HELP = [
    ".help  .exit",
]

# An error in what was typed: sql says it and goes on. Any other error is a bug, and it stops sql.
class SqlError(Exception):
    pass
def fail(message):
    raise SqlError(message)

# Run one statement, and give back the answer.
def run(sql):
    fail(f"unknown statement {sql.split()[0].lower()}")

# A line that starts with a dot is a command for sql itself.
def command(line):
    if line == ".help":
        return "\n".join(HELP)
    fail(f"unknown command {line.split(' ')[0]}")

print("sql: ready. Type .help for the commands.")
while True:
    try:
        # The prompt shows only at a terminal, not when another program sends the statements.
        line = input("sql> " if sys.stdin.isatty() else "").strip()
    except EOFError:  # the input has ended
        break
    if line == ".exit":
        break
    try:
        if line:
            print(command(line) if line.startswith(".") else run(line))
    except SqlError as e:
        print(f"error: {e}")
