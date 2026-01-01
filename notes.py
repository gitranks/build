# notes: search over your own notes, and answers from them, written from nothing, with no library.
# Start it: python3 notes.py on macOS and Linux, python notes.py or py notes.py on Windows. Then type add notes.
import sys

# Read and write UTF-8 with plain line ends on every system, Windows too.
sys.stdin.reconfigure(encoding="utf-8")
sys.stdout.reconfigure(encoding="utf-8", newline="\n")

# The commands you can type, as help shows them.
HELP = "\n".join([
    "help             this list",
    "exit             stop notes",
])

# Do one command you typed.
def run(command, arg):
    if command == "help":
        print(HELP)
    else:
        print(f"notes: unknown command {command}. Type help for the commands.")

# Read your lines one at a time. The prompt shows only at a terminal, not when a program sends the lines.
def line():
    if sys.stdin.isatty():
        print("notes> ", end="", flush=True)
    return sys.stdin.readline() or None

print("notes: ready. Type help for the commands.")
while (said := line()) is not None:
    text = said.strip()
    command, _, arg = text.partition(" ")
    if command == "exit":
        break
    if text:
        run(command, arg.strip())
