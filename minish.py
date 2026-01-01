# minish: a small command shell, written from nothing, with no library.
# You type a command, such as echo hello, and it runs it. Start it with: python minish.py
import sys

# Read and write UTF-8 with plain line ends on every system, Windows too. Each line goes out as soon as it ends.
sys.stdin.reconfigure(encoding="utf-8")
sys.stdout.reconfigure(encoding="utf-8", newline="\n", line_buffering=True)
sys.stderr.reconfigure(encoding="utf-8", newline="\n")

status = 0  # the exit code of the last command


# Split the line into words and run the command the first word names. minish knows no command but exit yet.
def run_line(line):
    global status
    words = [word for word in line.replace("\t", " ").split(" ") if word]
    if not words:
        return
    if words[0] == "exit":
        sys.exit(status)
    sys.stderr.write(f"minish: {words[0]}: command not found\n")
    status = 127


# Read a line, run it, and again. The prompt $ shows only when a person types at a terminal.
while True:
    if sys.stdin.isatty():
        print("$ ", end="", flush=True)
    line = sys.stdin.readline()
    if not line:
        break
    run_line(line.rstrip("\n"))
sys.exit(status)
