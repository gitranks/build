# limiter: a rate limiter, written from nothing, with no library.
# You type hit alice, and it answers allowed or denied. Start it with: python limiter.py
import re
import sys

# Read and write UTF-8 with plain line ends on every system, Windows too.
sys.stdin.reconfigure(encoding="utf-8")
sys.stdout.reconfigure(encoding="utf-8", newline="\n")

# The commands the limiter knows, as help shows them.
HELP = [
    "hit <key> [cost]      one request from the key, worth cost hits: allowed or denied",
    "hits <key> <count>    many requests from the key, all at the same moment",
    "use <algorithm>       count with another algorithm, such as use log",
    "plan <key> <plan>     put the key on a plan: free or pro",
    "keys                  count the keys the limiter keeps",
    "compare [bursts]      the same bursts through every algorithm",
    "on <server> hit ...   send hit or hits through server a or b",
    "store [down|up]       count what the shared store holds, or take it down or up",
    "fail open|closed      what a server does when the store is down",
    "race <key>            two servers take a hit from the key at the same moment",
    "wait <seconds>        move the clock on, such as wait 2.5",
    "time                  say what the clock reads",
    "reset                 set the clock back to 0s and forget every key",
    "help                  this list",
    "exit                  stop the limiter",
]

# The clock, in milliseconds. Only wait moves it, and the real clock is never read, so every run is the same.
now = 0


# A whole number of thousandths as a decimal: 2500 is 2.5, and 3000 is 3.
def num(thousandths):
    return str(thousandths // 1000) if thousandths % 1000 == 0 else str(thousandths / 1000)


def secs(ms):
    return num(ms) + "s"


# Seconds as typed, such as 2.5, in whole milliseconds; None when the text is not a number of that shape.
def parse_seconds(text):
    return round(float(text) * 1000) if re.fullmatch(r"[0-9]{1,6}(\.[0-9]{1,3})?", text or "") else None


# The plans, each with its rule: at most limit hits in a window of so many milliseconds. A key is on free until plan
# puts it on another.
PLANS = {"free": {"limit": 5, "window": 10000}, "pro": {"limit": 20, "window": 10000}}
plans = {}


def rule_of(key):
    return PLANS[plans.get(key, "free")]


# Fixed window: count the hits in windows of the rule's length: 0s to 10s, then 10s to 20s, and on.
# It answers a pair: allowed or not, and what to say.
windows = {}


def fixed(key, rule, cost):
    start = now - now % rule["window"]
    w = windows.get(key)
    if not w or w["start"] != start:
        w = windows[key] = {"start": start, "count": 0}
    where = f"in the window {secs(start)} to {secs(start + rule['window'])}"
    if w["count"] + cost > rule["limit"]:
        return False, f"try again in {secs(start + rule['window'] - now)}"
    w["count"] += cost
    return True, f"{w['count']} of {rule['limit']} {where}"


# Sliding window log: note when each hit came, and count the ones of the last 10s, wherever that window starts.
logs = {}


def log(key, rule, cost):
    times = logs[key] = [time for time in logs.get(key, []) if time > now - rule["window"]]
    where = f"in the last {secs(rule['window'])}"
    # A hit worth 3 needs 3 places: it waits for the third of the hits that must leave.
    leave = len(times) + cost - rule["limit"]
    if leave > 0:
        return False, f"try again in {secs(times[leave - 1] + rule['window'] - now)}"
    times.extend([now] * cost)
    return True, f"{len(times)} of {rule['limit']} {where}"


# Sliding window counter: two counts for each key, this window's and the one before. The one before counts only for
# the part of it still inside the last 10s. Two numbers in place of a log: close to it, but not exact.
pairs = {}


def sliding(key, rule, cost):
    size = rule["window"]
    start = now - now % size
    p = pairs.get(key, {"start": start, "before": 0, "count": 0})
    if p["start"] != start:
        p = {"start": start, "before": p["count"] if p["start"] == start - size else 0, "count": 0}
    pairs[key] = p
    # The hits of the last 10s times the window's size, so the sum is a whole number: nothing to round.
    used = p["before"] * (size - (now - start)) + p["count"] * size
    if used + cost * size > rule["limit"] * size:
        # There is room later in this window, as the one before weighs less, or else in the next window.
        before, count, at = (p["before"], p["count"], start) if p["count"] + cost <= rule["limit"] else (p["count"], 0, start + size)
        return False, f"try again in {secs(at + size - (rule['limit'] - count - cost) * size // before - now)}"
    p["count"] += cost
    return True, f"about {num((used + cost * size) * 1000 // size)} of {rule['limit']} in the last {secs(size)}"


# Token bucket: each key has a bucket of 5 tokens that refills at 5 tokens each 10s, one every 2s. A hit takes a
# token, and an empty bucket says no. A token is counted as 10000 units, so the sums stay whole numbers.
buckets = {}


def bucket(key, rule, cost):
    full = rule["limit"] * rule["window"]
    b = buckets.setdefault(key, {"units": full, "at": now})
    b["units"] = min(full, b["units"] + (now - b["at"]) * rule["limit"])
    b["at"] = now
    need = cost * rule["window"]
    if b["units"] < need:
        return False, f"try again in {secs(-(-(need - b['units']) // rule['limit']))}"
    b["units"] -= need
    left = b["units"] * 1000 // rule["window"]
    return True, f"{num(left)} of {rule['limit']} tokens left" if left else "the bucket is empty now"


# Leaky bucket: hits wait in a queue that lets one out every 2s, a steady flow. A full queue says no. For each key
# it keeps one number: when its queue is empty again.
queues = {}


def leaky(key, rule, cost):
    gap = rule["window"] // rule["limit"]
    out = max(now, queues.get(key, now))  # when this hit goes out
    over = out - now + cost * gap - rule["limit"] * gap
    if over > 0:
        return False, f"the queue is full, try again in {secs(over)}"
    queues[key] = out + cost * gap
    return True, "goes out now" if out == now else f"waits in the queue, goes out at {secs(out)}"


# The algorithms by name, each with what it is called, and the one in use.
ALGORITHMS = {
    "fixed": ("the fixed window", fixed),
    "log": ("the sliding window log", log),
    "sliding": ("the sliding window counter", sliding),
    "bucket": ("the token bucket", bucket),
    "leaky": ("the leaky bucket", leaky),
}
using = "fixed"


# One hit from a key: what the limiter answers.
def take(key, cost):
    rule = rule_of(key)
    if cost > rule["limit"]:
        return False, f"it costs {cost}, more than the limit of {rule['limit']}"
    if server:
        return hit_on(server, key, rule, cost)
    return ALGORITHMS[using][1](key, rule, cost)


# Forget each key that is back to where a new key starts: keeping it would only use memory.
def forget():
    for key, w in list(windows.items()):
        if now >= w["start"] + rule_of(key)["window"]:
            del windows[key]
    for key, times in list(logs.items()):
        if all(time <= now - rule_of(key)["window"] for time in times):
            del logs[key]
    for key, p in list(pairs.items()):
        if now >= p["start"] + 2 * rule_of(key)["window"]:
            del pairs[key]
    for key, b in list(buckets.items()):
        rule = rule_of(key)
        if b["units"] + (now - b["at"]) * rule["limit"] >= rule["limit"] * rule["window"]:
            del buckets[key]
    for key, out in list(queues.items()):
        if out <= now:
            del queues[key]


# Send the same bursts through every algorithm, on the free plan, each on a key of its own that is forgotten after.
# A burst such as 10@9.5 is 10 hits at 9.5s, on a clock of its own that starts at 0s.
def compare(bursts):
    global now
    parsed = []
    for burst in bursts or ["10@9", "10@11", "10@19"]:
        match = re.fullmatch(r"([0-9]{1,3})@(.*)", burst)
        at = parse_seconds(match[2]) if match else None
        parsed.append((int(match[1]), at) if match and at is not None else (0, -1))
    if any(count < 1 or at < (parsed[i - 1][1] if i else 0) for i, (count, at) in enumerate(parsed)):
        return "usage: compare [bursts], such as compare 10@9.5 10@10.5: count@seconds, in time order"
    saved = now
    said = []
    for name, (_, limiter) in ALGORITHMS.items():
        key = f"compare {name}"  # a key with a space, which no hit typed at the prompt can have
        allowed = []
        for count, at in parsed:
            now = at
            allowed.append(str(sum(1 for _ in range(count) if limiter(key, PLANS["free"], 1)[0]) or "none"))
        for kept in (windows, logs, pairs, buckets, queues):
            kept.pop(key, None)
        said.append(f"{name} {', '.join(allowed)}")
    now = saved
    return "allowed in each burst: " + "; ".join(said)


# A store that servers share, as Redis would be: counts by name, behind a few calls.
class Store:
    def __init__(self):
        self.counts = {}
        self.down = False

    # Each count with the time it expires, as Redis keeps a time to live: an expired count reads as nothing.
    def get(self, name):
        value, until = self.counts.get(name, (0, 0))
        if now < until:
            return value
        self.counts.pop(name, None)
        return 0

    def set(self, name, value, until):
        self.counts[name] = (value, until)

    def held(self):
        for name in list(self.counts):
            self.get(name)  # reading an expired count drops it
        return len(self.counts)

    # Check and add in one step: nothing else runs in the store between the two, as with a script in Redis.
    def add(self, name, cost, limit, until):
        count = self.get(name) + cost
        if count > limit:
            return None
        self.set(name, count, until)
        return count


# Two servers behind a load balancer, counting with a fixed window. One program plays both, so we choose the order.
shared = Store()
SERVERS = {"a": shared, "b": shared}  # one store for both
server = ""  # the server a hit goes through, or "" for the limiter's own algorithms
fail_open = True  # what a server does with a hit when it can not reach the store


# A hit on a server: one call to the store, which checks and adds at once.
def hit_on(on, key, rule, cost):
    start = now - now % rule["window"]
    if SERVERS[on].down:
        return fail_open, f"the store is down, so {on} fails {'open' if fail_open else 'closed'}"
    count = SERVERS[on].add(f"{key} {start}", cost, rule["limit"], start + rule["window"])  # gone with its window
    if count is None:
        return False, f"try again in {secs(start + rule['window'] - now)}"
    return True, f"{count} of {rule['limit']} in the window {secs(start)} to {secs(start + rule['window'])}"


# Two servers take a hit from the same key at the same moment. The store runs one whole call, then the other.
def race(key):
    rule = rule_of(key)
    a, b = hit_on("a", key, rule, 1), hit_on("b", key, rule, 1)
    said = {True: "allowed", False: "denied"}
    return f"a: {said[a[0]]}, {a[1]}; b: {said[b[0]]}, {b[1]}"


# Run one command, its name and then its words, and give back the answer: always one line.
def run(words):
    global now
    global using
    global server
    global fail_open
    name, word, more = (words + [None, None])[:3]
    if name == "wait":
        ms = parse_seconds(word)
        if ms is None:
            return "usage: wait <seconds>, such as wait 2.5"
        now += ms
        forget()
        return f"the clock is at {secs(now)}"
    if name == "time":
        return f"the clock is at {secs(now)}"
    if name == "reset":
        now = 0
        windows.clear()
        logs.clear()
        pairs.clear()
        buckets.clear()
        queues.clear()
        plans.clear()
        shared.counts.clear()
        return "the clock is at 0s, and every key is forgotten"
    if name == "hit":
        cost = 1 if more is None else int(more) if re.fullmatch(r"[0-9]{1,4}", more) else 0
        if not word or cost < 1:
            return "usage: hit <key> [cost], a cost being a whole number from 1"
        ok, said = take(word, cost)
        return f"{'allowed' if ok else 'denied'}, {said}"
    if name == "hits":
        count = int(more) if re.fullmatch(r"[0-9]{1,4}", more or "") else 0
        if not word or count < 1 or count > 1000:
            return "usage: hits <key> <count>, a count from 1 to 1000"
        allowed = sum(1 for _ in range(count) if take(word, 1)[0])
        return f"{word}: {allowed or 'none'} allowed, {count - allowed or 'none'} denied"
    if name == "use":
        if word not in ALGORITHMS:
            return "usage: use <algorithm>, one of " + ", ".join(ALGORITHMS)
        using = word
        return f"using {ALGORITHMS[word][0]}"
    if name == "plan":
        if not word or more not in PLANS:
            return "usage: plan <key> <plan>, a plan being free or pro"
        plans[word] = more
        return f"{word} is on {more}: {PLANS[more]['limit']} hits each {secs(PLANS[more]['window'])}"
    if name == "keys":
        kept = {"fixed": windows, "log": logs, "sliding": pairs, "bucket": buckets, "leaky": queues}
        held = [f"{what} {len(keys)}" for what, keys in kept.items() if keys]
        return "keys kept: " + ", ".join(held) if held else "no keys kept"
    if name == "compare":
        return compare(words[1:])
    if name == "on":
        if word not in SERVERS or more not in ("hit", "hits"):
            return "usage: on <server> hit <key>, or hits, a server being a or b"
        server = word
        answer = run(words[2:])
        server = ""
        return f"{word}: {answer}"
    if name == "store":
        if word in ("down", "up"):
            shared.down = word == "down"
        elif word:
            return "usage: store, store down or store up"
        if shared.down:
            return "the store is down"
        held = shared.held()
        return f"the store holds {held} {'count' if held == 1 else 'counts'}" if held else "the store holds no counts"
    if name == "race":
        return race(word) if word else "usage: race <key>"
    if name == "fail":
        if word not in ("open", "closed"):
            return "usage: fail open or fail closed"
        fail_open = word == "open"
        return f"when the store is down, the servers fail {word}"
    if name == "help":
        return "\n".join(HELP)
    return f"unknown command: {name}. Type help for the list."


print("limiter: ready. Type help for the commands.")
while True:
    try:
        # The prompt limiter> shows only when you type at a terminal, not when another program sends the commands.
        line = input("limiter> " if sys.stdin.isatty() else "")
    except EOFError:  # the input has ended
        break
    words = line.split()
    if words[:1] == ["exit"]:
        break
    if words:
        print(run(words))
