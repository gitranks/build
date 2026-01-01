# my-client: an MCP client, written from nothing, with no library. It starts an MCP server as a child program
# and talks to it in JSON-RPC, one message a line. Start it with python client.py, then type help.
import json
import queue
import re
import subprocess
import sys
import threading

# Read and write UTF-8 with plain line ends on every system, Windows too.
sys.stdin.reconfigure(encoding="utf-8")
sys.stdout.reconfigure(encoding="utf-8", newline="\n")
sys.stderr.reconfigure(encoding="utf-8", newline="\n")

# The commands the client knows, as help shows them.
HELP = [
    "connect <command>        start an MCP server: connect python .gitranks/server.py",
    "request <method>         send any request: request ping",
    "help                     this list",
    "exit                     stop the client",
]
server = None
lines = queue.Queue()  # the server's lines not read yet, and None once it stopped
stopped = ""
next_id = 1


def say(text):
    print(text, flush=True)


def first_word(text):
    return re.match(r"(\S*)\s*(.*)", text.strip(), re.S).groups()


# A thread reads each line the server writes into a queue, so the client can wait for one with a time limit.
def read_output(child, inbox):
    global server, stopped
    for raw in child.stdout:
        line = raw.decode("utf-8", "replace").strip()
        if line:
            inbox.put(line)
    if server is child:
        server, stopped = None, f"the server stopped with code {child.wait()}"
    inbox.put(None)


def send(message):
    try:
        server.stdin.write((json.dumps({"jsonrpc": "2.0", **message}) + "\n").encode())
        server.stdin.flush()
    except (AttributeError, OSError):  # no server, or one that stopped: its end says why
        pass


# Send a request, then read the server's lines until the answer with the same id.
def request(method, params=None):
    global next_id
    if not server and lines.empty():
        raise RuntimeError(stopped or "connect to a server first")
    id, next_id = next_id, next_id + 1
    send({"id": id, "method": method, "params": params or {}})
    while True:
        line = lines.get()
        if line is None:
            raise RuntimeError(stopped or "connect to a server first")
        try:
            msg = json.loads(line)
        except ValueError:
            say(f"the server wrote a line that is not JSON: {line}")
            continue
        if isinstance(msg, dict) and msg.get("id") == id and "method" not in msg:
            if "error" in msg:
                raise RuntimeError(f"error {msg['error'].get('code')}: {msg['error'].get('message')}")
            return msg.get("result") or {}


def connect(command):
    global server, lines, stopped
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
    lines, stopped = queue.Queue(), ""
    threading.Thread(target=read_output, args=(child, lines), daemon=True).start()
    say(f"started: {command}")


def run(word, rest):
    if word == "help":
        for line in HELP:
            say(line)
    elif word == "connect":
        connect(rest)
    elif word == "request":
        say(f"result: {json.dumps(request(rest), ensure_ascii=False, separators=(',', ':'))}")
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
    try:
        run(*first_word(line))
    except Exception as error:  # the command failed: say why, and read the next one
        say(str(error))
