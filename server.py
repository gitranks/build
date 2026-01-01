# server: a model server that batches requests, written from nothing, with no library.
# Callers send requests, and a slow stand-in model writes each reply a token at a time. Start it with: python server.py
import sys
from dataclasses import dataclass

# Read and write UTF-8 with plain line ends on every system, Windows too.
sys.stdin.reconfigure(encoding="utf-8")
sys.stdout.reconfigure(encoding="utf-8", newline="\n")

# The commands server knows, as help shows them.
HELP = [
    "send <caller> <tokens>  a caller asks for a reply of so many tokens",
    "help                    this list",
    "exit                    stop server",
]


# A request, as the server keeps it.
@dataclass
class Request:
    id: str  # r1, r2 and on, in the order they came
    caller: str  # who sent it, such as ana
    tokens: int  # how many tokens its reply has
    state: str  # waiting, running or done, and later refused, cancelled, timed out or failed


# The server: the requests and the queue they wait in.
class Server:
    def __init__(self):
        self.requests = []  # every request, in the order it came
        self.queue = []  # the requests that wait for the model, the oldest first

    # A caller sends a request. It waits in the queue for the model.
    def send(self, caller, tokens):
        request = Request(id=f"r{len(self.requests) + 1}", caller=caller, tokens=tokens, state="waiting")
        self.requests.append(request)
        self.queue.append(request)
        return f"{request.id} from {caller}: {tokens} {'token' if tokens == 1 else 'tokens'}, {len(self.queue)} waiting"


# Run one command, its name and then its words, and give back the answer.
def run(words):
    name, rest = words[0], words[1:]
    tokens = int(rest[1]) if len(rest) == 2 and rest[1].isascii() and rest[1].isdigit() else 0
    if name == "send":
        return server.send(rest[0], tokens) if len(rest) == 2 and 1 <= tokens <= 50 else "usage: send <caller> <tokens>, tokens from 1 to 50"
    if name == "help":
        return "\n".join(HELP)
    return f"unknown command: {name}. Type help for the list."


server = Server()
print("server: ready. Type help for the commands.")
while True:
    try:
        # The prompt server> shows only when you type at a terminal, not when another program sends the commands.
        line = input("server> " if sys.stdin.isatty() else "")
    except EOFError:  # the input has ended
        break
    words = line.split()
    if words[:1] == ["exit"]:
        break
    if words:
        print(run(words))
