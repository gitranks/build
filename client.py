# my-client: an MCP client, written from nothing, with no library. It starts an MCP server as a child program
# and talks to it in JSON-RPC, one message a line. Start it with python client.py, then type help.
import sys

# Read and write UTF-8 with plain line ends on every system, Windows too.
sys.stdin.reconfigure(encoding="utf-8")
sys.stdout.reconfigure(encoding="utf-8", newline="\n")
sys.stderr.reconfigure(encoding="utf-8", newline="\n")

# The commands the client knows, as help shows them.
HELP = [
    "help                     this list",
    "exit                     stop the client",
]


def say(text):
    print(text, flush=True)


def run(word):
    if word == "help":
        for line in HELP:
            say(line)
    elif word:
        say(f"unknown command: {word}. Type help for the list.")


# Read your commands one at a time. The prompt shows only when you type at a terminal.
say("my-client: ready. Type help for the commands.")
while True:
    try:
        line = input("client> " if sys.stdin.isatty() else "")
    except EOFError:  # the input has ended
        break
    if line.strip() == "exit":
        break
    run(line.strip())
