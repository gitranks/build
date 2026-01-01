# my-client: an MCP client, written from nothing, with no library. It starts an MCP server as a child program
# and talks to it in JSON-RPC, one message a line. Start it with python client.py, then type help.
import re
import subprocess
import sys

# Read and write UTF-8 with plain line ends on every system, Windows too.
sys.stdin.reconfigure(encoding="utf-8")
sys.stdout.reconfigure(encoding="utf-8", newline="\n")
sys.stderr.reconfigure(encoding="utf-8", newline="\n")

# The commands the client knows, as help shows them.
HELP = [
    "connect <command>        start an MCP server: connect python .gitranks/server.py",
    "help                     this list",
    "exit                     stop the client",
]
server = None


def say(text):
    print(text, flush=True)


def first_word(text):
    return re.match(r"(\S*)\s*(.*)", text.strip(), re.S).groups()


def connect(command):
    global server
    words = [quoted or plain for quoted, plain in re.findall(r'"([^"]*)"|(\S+)', command)]
    if not words:
        return say("connect needs a command: connect python .gitranks/server.py")
    if server:
        server.kill()
    server = None
    # python is the Python that runs this client, so the same command works on every system.
    program = sys.executable if words[0] in ("python", "python3", "py") else words[0]
    try:
        child = subprocess.Popen([program, *words[1:]], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
    except OSError as error:
        return say(f"could not start {words[0]}: {'no such program' if isinstance(error, FileNotFoundError) else error}")
    server = child
    say(f"started: {command}")


def run(word, rest):
    if word == "help":
        for line in HELP:
            say(line)
    elif word == "connect":
        connect(rest)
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
    run(*first_word(line))
