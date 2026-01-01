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
    "report                  tokens a second, how busy the model was, how long callers wait",
    "cancel <request>        the caller of a request goes away, such as cancel r2",
    "fail                    the model step that ends next fails",
    "compare [ms]            one load with batches of 1, 2, 4 and 8, a request every so many ms",
    "help                    this list",
    "exit                    stop server",
]

# The stand-in model's made-up speed. Each step of the model writes one more token for every request on it.
STEP = 40  # ms each step takes, however many requests it writes for
EACH = 10  # ms more for each request in the step
SIZE = 4  # the most requests the model takes at once
WAIT = 100  # ms the oldest request waits for a full batch before a smaller one starts
QUEUE = 40  # the most tokens the queue holds: a request that would go past it is refused
GIVE_UP = 300  # ms a caller waits for the model, then it gives up. The server sees it when a step starts.


# A request, as the server keeps it.
@dataclass
class Request:
    id: str  # r1, r2 and on, in the order they came
    caller: str  # who sent it, such as ana
    tokens: int  # how many tokens its reply has
    state: str  # waiting, running or done, and later refused, cancelled, timed out or failed
    at: int  # the time it came, in ms
    sent: int = 0  # how many of its tokens went back to the caller so far
    first: int | None = None  # the time its first token went back
    done: int | None = None  # the time its last token went back


# A number of tokens, as a person says it: 1 token, 2 tokens.
def tokens_of(n):
    return f"{n} {'token' if n == 1 else 'tokens'}"


# a / b rounded to a whole number, a half up. Only whole numbers go in, so every language rounds the same way.
def round_(a, b):
    return (2 * a + b) // (2 * b)


# The average and the worst of some waits, in ms.
def spread(waits):
    return f"{round_(sum(waits), len(waits))}ms on average, {max(waits)}ms at worst"


# The tokens a second one caller gets after its first token, over replies that are done. 0 when none had a second.
def after_first(done):
    ms = sum(r.done - r.first for r in done)
    return round_(sum(r.tokens - 1 for r in done) * 1000, ms) if ms else 0


# The server: the requests and the queue they wait in.
class Server:
    def __init__(self, size):
        self.size = size  # the most requests the model takes at once
        self.requests = []  # every request, in the order it came
        self.queue = []  # the requests that wait for the model, the oldest first
        self.now = 0  # the clock, in ms. It moves only when you tick, never by itself.
        self.batch = []  # the requests on the model
        self.ends = -1  # the time the model's step ends, or -1 while the model is idle
        self.places = 0  # how many requests the step in progress was started for
        self.busy = 0  # the ms the model worked, step by step
        self.paid = 0  # the places of every step: one for each request a step was started for
        self.used = 0  # the places that wrote a token
        self.fails = False  # whether the step that ends next fails

    # A caller sends a request. It waits in the queue for the model.
    def send(self, caller, tokens):
        request = Request(id=f"r{len(self.requests) + 1}", caller=caller, tokens=tokens, state="waiting", at=self.now)
        self.requests.append(request)
        waiting = sum(each.tokens for each in self.queue)
        if waiting + tokens > QUEUE:
            request.state = "refused"
            return f"{request.id} from {caller} refused: {tokens_of(waiting)} wait already, {QUEUE} at most. Try again later."
        self.queue.append(request)
        return f"{request.id} from {caller}: {tokens_of(tokens)}, {len(self.queue)} waiting"

    # The time, what the model is doing, and what waits.
    def status(self):
        said = [f"time {self.now}ms, the model is " + ("idle" if self.ends < 0 else f"on a step until {self.ends}ms")]
        if self.batch:
            said.append("on the model: " + ", ".join(f"{r.id} {r.sent}/{r.tokens}" for r in self.batch))
        waiting = [f"{r.id} from {r.caller} for {tokens_of(r.tokens)}, {self.now - r.at}ms so far" for r in self.queue]
        said.append("waiting: " + "; ".join(waiting) if waiting else "nothing waits")
        return "\n".join(said)

    # The caller of a request goes away. A waiting request leaves the queue. A running one leaves the model: the step in
    # progress still costs its place, but from the next step the place is free. The other callers go on as before.
    def cancel(self, name):
        request = next((r for r in self.requests if r.id == name), None)
        if not request:
            return "usage: cancel <request>, such as cancel r2"
        if request.state not in ("waiting", "running"):
            return f"{name} is {request.state}: nothing to cancel"
        self.queue = [r for r in self.queue if r is not request]
        self.batch = [r for r in self.batch if r is not request]
        was = request.state
        request.state = "cancelled"
        if was == "waiting":
            return f"{name} cancelled: it never reached the model"
        return f"{name} cancelled after {request.sent} of {tokens_of(request.tokens)}: its place is free from the next step"

    # When the idle model starts its next step: at once while a batch runs or a full batch waits, else once the
    # oldest request has waited WAIT ms.
    def starts_at(self):
        if self.batch or len(self.queue) >= self.size:
            return self.now
        return self.queue[0].at + WAIT if self.queue else float("inf")

    # Move the clock on to the time `to`. Gives back what happened on the way, a line each.
    def advance(self, to):
        said = []
        while True:
            at = self.ends if self.ends >= 0 else self.starts_at()
            if at > to:
                break
            self.now = max(self.now, at)
            if self.ends >= 0:
                self.end(said)
            else:
                self.begin(said)
        self.now = to
        return said

    # The model starts a step. Before each step, the requests that wait join it while there is a free place.
    def begin(self, said):
        for r in [each for each in self.queue if self.now - each.at >= GIVE_UP]:
            r.state = "timed out"
            said.append(f"{self.now}ms: {r.id} timed out: {r.caller} waited {self.now - r.at}ms, {GIVE_UP} at most")
        self.queue = [r for r in self.queue if r.state == "waiting"]
        joined = []
        while len(self.batch) < self.size and self.queue:
            r = self.next_to_join()
            self.queue = [each for each in self.queue if each is not r]
            r.state = "running"
            self.batch.append(r)
            joined.append(r.id)
        if joined:
            said.append(f"{self.now}ms: {', '.join(joined)} {'joins' if len(joined) == 1 else 'join'}, {len(self.batch)} on the model")
        if not self.batch:
            return
        self.places = len(self.batch)
        self.ends = self.now + STEP + EACH * self.places

    # The next request to join: the oldest of the caller with the fewest requests on the model. So a caller who sends
    # many requests at once cannot take every place while others wait.
    def next_to_join(self):
        def on(caller):
            return len([r for r in self.batch if r.caller == caller])

        best = self.queue[0]
        for r in self.queue:
            if on(r.caller) < on(best.caller):
                best = r
        return best

    # A step ends: each request on the model gets one more token, sent to its caller at once. A request with all its
    # tokens is done.
    def end(self, said):
        self.ends = -1
        self.busy += STEP + EACH * self.places
        self.paid += self.places
        if self.fails:
            return self.failed(said)
        out = []
        for r in self.batch:
            r.sent += 1
            if r.first is None:
                r.first = self.now
            if r.sent == r.tokens:
                r.state = "done"
                r.done = self.now
            out.append(f"{r.id} {r.sent}/{r.tokens}" + (" done" if r.state == "done" else ""))
        self.used += len(out)
        if out:
            said.append(f"{self.now}ms: " + ", ".join(out))
        self.batch = [r for r in self.batch if r.state == "running"]

    # The step failed, and no request on it got its token. One with no token yet goes back to the front of the queue
    # to run again: its caller has seen nothing. One whose caller has tokens already fails: a new reply would not
    # follow on from them. The queue is kept, and the model goes on with the next step.
    def failed(self, said):
        self.fails = False
        what = []
        for r in self.batch:
            r.state = "failed" if r.sent else "waiting"
            what.append(f"{r.id} fails after {r.sent} of {tokens_of(r.tokens)}" if r.sent else f"{r.id} goes back to the front of the queue")
        said.append(f"{self.now}ms: the model step failed: " + "; ".join(what))
        self.queue = [r for r in self.batch if r.state == "waiting"] + self.queue
        self.batch = []

    # The numbers of a model server: how much it serves, and later how long callers wait.
    def report(self):
        counts = {}
        for r in self.requests:
            counts[r.state] = counts.get(r.state, 0) + 1
        said = [f"time {self.now}ms: " + (", ".join(f"{n} {state}" for state, n in counts.items()) or "no requests yet")]
        if not self.now:
            return "\n".join(said)
        sent = sum(r.sent for r in self.requests)
        said.append(f"tokens a second: {round_(sent * 1000, self.now)} in all, from {tokens_of(sent)} sent in {self.now}ms")
        busy = f"the model was busy {self.busy}ms of {self.now}ms: {round_(self.busy * 100, self.now)}%"
        said.append(f"{busy}, for {self.paid} places in its steps, {self.used} of them used")
        done = [r for r in self.requests if r.state == "done"]
        if not done:
            return "\n".join(said)
        speed = after_first(done)
        after = f"; after it, {speed} tokens a second for one caller" if speed else ""
        said.append(f"first token: {spread([r.first - r.at for r in done])}{after}")
        said.append(f"whole reply: {spread([r.done - r.at for r in done])}")
        return "\n".join(said)


# The load compare sends: eight requests of different lengths, from three callers in turn.
LOAD = [6, 2, 9, 4, 3, 8, 5, 1]


# The same load on four servers, with batches of 1, 2, 4 and 8, a request every `gap` ms. A line for each: how many
# were served, the tokens a second in all until the last reply ended, the tokens a second for one caller after its
# first token, and the average wait for the first token. A refused or timed out request is not served.
def compare(gap):
    said = []
    for size in [1, 2, 4, 8]:
        server = Server(size)
        for i, tokens in enumerate(LOAD):
            server.advance(i * gap)
            server.send(["ana", "bob", "cy"][i % 3], tokens)
        server.advance(60000)
        done = [r for r in server.requests if r.state == "done"]
        in_all = round_(sum(r.tokens for r in done) * 1000, max(r.done for r in done))
        first = round_(sum(r.first - r.at for r in done), len(done))
        said.append(f"batch of {size}: {len(done)} of {len(LOAD)} served, {in_all} tokens a second in all, {after_first(done)} for one caller, first token after {first}ms")
    return "\n".join(said)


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
    if name == "report":
        return server.report()
    if name == "cancel":
        return server.cancel(rest[0]) if len(rest) == 1 else "usage: cancel <request>, such as cancel r2"
    if name == "fail":
        server.fails = True
        return "the model step that ends next fails"
    if name == "compare":
        return compare(20) if not rest else compare(ms) if 0 <= ms <= 1000 else "usage: compare [ms], from 0 to 1000"
    if name == "help":
        return "\n".join(HELP)
    return f"unknown command: {name}. Type help for the list."


server = Server(SIZE)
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
