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
    "tick <ms>               move the clock on",
    "status                  the time, what the model is doing and what waits",
    "help                    this list",
    "exit                    stop server",
]

# The stand-in model's made-up speed. Each step of the model writes one more token for every request on it.
STEP = 40  # ms each step takes, however many requests it writes for
EACH = 10  # ms more for each request in the step


# A request, as the server keeps it.
@dataclass
class Request:
    id: str  # r1, r2 and on, in the order they came
    caller: str  # who sent it, such as ana
    tokens: int  # how many tokens its reply has
    state: str  # waiting, running or done, and later refused, cancelled, timed out or failed
    at: int  # the time it came, in ms


# A number of tokens, as a person says it: 1 token, 2 tokens.
def tokens_of(n):
    return f"{n} {'token' if n == 1 else 'tokens'}"


# The server: the requests and the queue they wait in.
class Server:
    def __init__(self):
        self.requests = []  # every request, in the order it came
        self.queue = []  # the requests that wait for the model, the oldest first
        self.now = 0  # the clock, in ms. It moves only when you tick, never by itself.
        self.batch = []  # the requests on the model
        self.ends = -1  # the time the model's step ends, or -1 while the model is idle

    # A caller sends a request. It waits in the queue for the model.
    def send(self, caller, tokens):
        request = Request(id=f"r{len(self.requests) + 1}", caller=caller, tokens=tokens, state="waiting", at=self.now)
        self.requests.append(request)
        self.queue.append(request)
        return f"{request.id} from {caller}: {tokens_of(tokens)}, {len(self.queue)} waiting"

    # The time, what the model is doing, and what waits.
    def status(self):
        said = [f"time {self.now}ms"]
        waiting = [f"{r.id} from {r.caller} for {tokens_of(r.tokens)}, {self.now - r.at}ms so far" for r in self.queue]
        said.append("waiting: " + "; ".join(waiting) if waiting else "nothing waits")
        return "\n".join(said)

    # Move the clock on to the time `to`. Gives back what happened on the way, a line each.
    def advance(self, to):
        said = []
        while True:
            at = self.ends if self.ends >= 0 else self.now if self.queue else float("inf")
            if at > to:
                break
            self.now = max(self.now, at)
            if self.ends >= 0:
                self.end(said)
            else:
                self.begin(said)
        self.now = to
        return said

    # The model takes the oldest request and writes its whole reply: one step for each token.
    def begin(self, said):
        self.batch = [self.queue.pop(0)]
        self.batch[0].state = "running"
        self.ends = self.now + (STEP + EACH) * self.batch[0].tokens

    # The reply is written, and its caller gets it whole.
    def end(self, said):
        self.ends = -1
        for r in self.batch:
            r.state = "done"
            said.append(f"{self.now}ms: {r.id} done: all {tokens_of(r.tokens)} go to {r.caller} at once, {self.now - r.at}ms after it came")
        self.batch = []


# Run one command, its name and then its words, and give back the answer.
def run(words):
    name, rest = words[0], words[1:]
    tokens = int(rest[1]) if len(rest) == 2 and rest[1].isascii() and rest[1].isdigit() else 0
    if name == "send":
        return server.send(rest[0], tokens) if len(rest) == 2 and 1 <= tokens <= 50 else "usage: send <caller> <tokens>, tokens from 1 to 50"
    ms = int(rest[0]) if rest and rest[0].isascii() and rest[0].isdigit() else -1
    if name == "tick":
        return "\n".join([*server.advance(server.now + ms), f"time {server.now}ms"]) if 1 <= ms <= 60000 else "usage: tick <ms>, from 1 to 60000"
    if name == "status":
        return server.status()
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
