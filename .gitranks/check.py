# The quiet check: it writes test files made from the seed into folders of its own, runs tr on them and prints what
# tr said. It decides nothing: GitRanks compares.
import hashlib
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time

sys.stdout.reconfigure(encoding="utf-8", newline="\n")
step = sys.argv[1] if len(sys.argv) > 1 else ""
n = 1
for ch in sys.argv[2] if len(sys.argv) > 2 else "1":
    n = (n * 31 + ord(ch)) % 2147483647


def pick(options):
    global n
    n = (n * 48271) % 2147483647 or 1
    return options[n % len(options)]


said = []  # each line to print, with the step it is about, or "always"
TR = os.path.abspath("tr.py")
folder = tempfile.mkdtemp(prefix="tr-check-")
ENV = {**os.environ, "PYTHONIOENCODING": "utf-8"}


def cut(line):
    line = re.sub(r"""(['"])[^'"]*[\\/]([^\\/'"]*)\1""", r"\1\2\1", line)
    return re.sub(r"(?:[A-Za-z]:)?[\\/]\S*[\\/]([^\\/\s]+)", r"\1", line)


# A test file in one of the check's folders, written from its lines. Its path, as tr prints it, names its step.
owner = {}


def put(box, about, path, lines):
    file = os.path.join(folder, box, path)
    os.makedirs(os.path.dirname(file), exist_ok=True)
    with open(file, "w", encoding="utf-8", newline="") as out:
        out.write("".join(line + "\n" for line in lines))
    owner[path] = about


# Run tr once in a folder. A line under a file's path goes to that file's step, any other line to about. All runs
# share 20 seconds, and a tr that hangs ends the check. Files, not pipes: a program left running can not keep the
# check waiting.
deadline = time.monotonic() + 20
stopped = False


def run(about, box, words, label=""):
    global stopped
    if stopped:
        return
    timeout = min(10, deadline - time.monotonic())
    if timeout < 0.5:
        stopped = True
        said.append(("always", "the check ran out of time: tr took too long"))
        return
    if label:
        said.append((about, label))
    os.makedirs(os.path.join(folder, box), exist_ok=True)
    with tempfile.TemporaryFile() as out, tempfile.TemporaryFile() as err:
        try:
            code = subprocess.run([sys.executable, TR, *words], cwd=os.path.join(folder, box), stdout=out, stderr=err, timeout=timeout, env=ENV).returncode
        except subprocess.TimeoutExpired:
            code = None
        out.seek(0)
        err.seek(0)
        stdout, stderr = out.read().decode("utf-8", "replace"), err.read().decode("utf-8", "replace")
    current = about
    for line in [line for line in stdout.split("\n") if line.strip()][:300]:
        if not line.startswith(" "):
            current = owner.get(line, about)
        said.append((current, cut(line.rstrip())))
    # A crash's line, with each path in it cut to its file's name.
    crash = [line for line in stderr.splitlines() if line[:1].isalpha() and "Error" in line.split(":")[0]]
    if crash:
        said.append(("always", "tr crashed: " + cut(crash[-1].strip())))
    if code is None:
        stopped = True
        said.append(("always", "tr did not stop, so the check stopped there"))
    else:
        said.append((about, f"exit code {code}"))


tail = "a-summary-and-an-exit-code"
deeper = pick(["deeper", "inner", "more"])
put("main", "find-the-test-files", "02_find_check.py", ['test("is found at the top")(lambda: None)'])
put("main", "find-the-test-files", f"02_find/{deeper}_check.py", ['test("is found in a folder")(lambda: None)'])
decoy = ['raise ValueError("tr must not load this file")']
for path in ["02_notes.py", ".cache/02_hidden_check.py", "__pycache__/02_cached_check.py"]:
    put("main", "find-the-test-files", path, decoy)
put("main", "find-the-test-files", pick(["02_find_check.txt", "02_find_check.py.bak", "test_02_find.py"]), decoy)
verbs = pick([["adds", "subtracts", "multiplies"], ["opens", "reads"], ["starts", "runs", "waits", "stops"]])
put("main", "collect-the-tests", "03_collect_check.py", [f'test("{verb}")(lambda: None)' for verb in verbs])
oops = pick(["the cart is empty", "no such user", "the door is shut"])
put("main", "run-each-test", "04_run_check.py", [
    "def boom(message): raise TypeError(message)",
    'test("runs first")(lambda: None)',
    f'test("throws")(lambda: boom("{oops}"))',
    'test("still runs after a failure")(lambda: None)',
])
a, b = pick([[2, 3], [7, 5], [40, 2]])
word = pick(["tr", "kiwi", "node"])
put("main", "expect-a-value", "05_expect_check.py", [
    f'test("adds")(lambda: expect({a} + {b}).to_be({a + b}))',
    f'test("is off by one")(lambda: expect({a} + {b}).to_be({a + b + 1}))',
    f'test("shouts")(lambda: expect("{word}".upper()).to_be("{word}"))',
])
put("green", "a-summary-and-an-exit-code", "06_green_check.py", ['test("passes")(lambda: None)', 'test("passes too")(lambda: None)'])
above = pick([1, 2, 4])
inner = pick(["deep", "nested", "sub"])
put("main", "where-it-failed", "07_where_check.py", ["# a line before the test"] * above + ['test("points at its line")(lambda: expect(1).to_be(2))'])
put("main", "where-it-failed", f"07_where/{inner}_check.py", ["", 'test("points into a folder")(lambda: expect("a").to_be("b"))'])
who, tag = pick([["ana", "admin"], ["bo", "guest"], ["cy", "owner"]])
put("main", "equal-all-the-way-down", "08_equal_check.py", [
    'test("same lists")(lambda: expect([1, 2, {"three": 3}]).to_equal([1, 2, {"three": 3}]))',
    f'test("differs deep inside")(lambda: expect({{"name": "{who}", "tags": ["a", "b"]}}).to_equal({{"name": "{who}", "tags": ["a", "{tag}"]}}))',
    'test("is one short")(lambda: expect([1, 2]).to_equal([1, 2, 3]))',
    'test("two lists with to_be")(lambda: expect([1]).to_be([1]))',
])
put("main", "a-file-that-breaks", "09_broken_check.py", ['test("never runs")(lambda: None)', f'raise TypeError("{pick(["no config", "the database is down", "a missing file"])}")'])
put("main", "a-file-that-breaks", "09_next_check.py", ['test("runs after a broken file")(lambda: None)'])
outer, nested = pick([["a cart", "when empty"], ["login", "with a bad password"], ["the parser", "on a blank line"]])
put("main", "group-with-describe", "10_describe_check.py", [
    f'with describe("{outer}"):',
    '    test("passes")(lambda: expect(1).to_be(1))',
    f'    with describe("{nested}"):',
    '        test("fails")(lambda: expect("x").to_be("y"))',
    'test("is outside every group")(lambda: None)',
])
setup = pick(["the setup broke", "no test user", "the fixture is missing"])
put("main", "before-and-after-each", "11_hooks_check.py", [
    "def boom(message): raise TypeError(message)",
    "log = []",
    'before_each(lambda: log.append("before"))',
    'after_each(lambda: log.append("after"))',
    'test("sees one before")(lambda: expect(log).to_equal(["before"]))',
    f'test("fails")(lambda: expect(len(log)).to_be({pick([5, 7, 9])}))',
    'test("sees the after of a failed test")(lambda: expect(log).to_equal(["before", "after", "before", "after", "before"]))',
    'with describe("a group"):',
    f'    before_each(lambda: boom("{setup}"))',
    '    test("never gets past its setup")(lambda: None)',
])
put("main", "skip-and-only", "12_only_check.py", ['test("is left out")(lambda: expect(1).to_be(2))', 'test.only("runs alone")(lambda: None)'])
put("main", "skip-and-only", "12_skip_check.py", ['test.skip("is not ready")(lambda: expect(1).to_be(2))', 'test("runs")(lambda: None)'])
fruit = pick(["kiwi", "plum", "pear"])
put("green", "pick-tests-by-name", "13_pick_check.py", [
    f'test("{fruit} one")(lambda: None)',
    f'test("{fruit} two")(lambda: None)',
    'test("has another name")(lambda: None)',
    f'with describe("{fruit}"):',
    '    test("in a group")(lambda: None)',
])
stone = pick(["ruby", "opal", "jade"])
for box in ["main", "bail"]:
    put(box, "stop-at-the-first-failure", "14_bail_check.py", ['test("passes")(lambda: None)', 'test("fails")(lambda: expect(2).to_be(3))', 'test("comes after the failure")(lambda: None)'])
    put(box, "stop-at-the-first-failure", f"14_{stone}_check.py", ['test("is in a later file")(lambda: None)'])
value, why = pick([[7, "the network is down"], [42, "timed out upstream"], [3, "no answer"]])
put("main", "async-tests", "15_async_check.py", [
    "import asyncio",
    f"async def waits(): expect(await asyncio.sleep(0, {value})).to_be({value})",
    'test("waits for a value")(waits)',
    f"async def late(): await asyncio.sleep(0); expect({value}).to_be({value + 1})",
    'test("fails after a wait")(late)',
    f'async def rejects(): raise TypeError("{why}")',
    'test("rejects")(rejects)',
])
ms = pick([20, 50, 80])
put("main", "a-time-limit", "16_time_check.py", [
    "import asyncio",
    "async def hour(): await asyncio.sleep(3600)",
    f'test("waits an hour", ms={ms})(hour)',
    "async def never(): await asyncio.get_running_loop().create_future()",
    'test("never settles", ms=50)(never)',
    "async def quick(): await asyncio.sleep(0)",
    'test("ends in time", ms=50)(quick)',
])
team = pick(["ana", "bo", "cy"])
put("order", "shuffle-with-a-seed", "17_order_check.py", [
    'state = {"user": ""}',
    f'test("signs in")(lambda: state.update(user="{team}"))',
    f'test("reads the name")(lambda: expect(state["user"]).to_be("{team}"))',
    'test("signs out")(lambda: state.update(user=""))',
])
name = pick(["ana", "bo", "cy"])
put("main", "a-function-that-records", "18_mock_check.py", [
    'greet = mock(lambda name: f"hi {name}")',
    f'test("answers like its impl")(lambda: expect(greet("{name}")).to_be("hi {name}"))',
    f'test("records each call")(lambda: expect(greet.calls).to_equal([["{name}"]]))',
    "send = mock()",
    "def sends(): send(1, 2); expect(send.calls).to_equal([[1, 3]])",
    'test("says which argument differs")(sends)',
])
times = pick([1, 3, 4])
put("main", "expect-the-calls", "19_calls_check.py", [
    "ping = mock()",
    'def twice(): ping("a"); ping("b"); expect(ping).to_have_been_called_times(2)',
    'test("is called twice")(twice)',
    'test("is called with b")(lambda: expect(ping).to_have_been_called_with("b"))',
    'test("is called with c")(lambda: expect(ping).to_have_been_called_with("c"))',
    f'test("counts its calls")(lambda: expect(ping).to_have_been_called_times({times}))',
    "quiet = mock()",
    'test("is called at all")(lambda: expect(quiet).to_have_been_called_with(1))',
])
price, other = pick([[5, 9], [12, 3], [7, 8]])
put("main", "fake-answers", "20_answers_check.py", [
    f"price = mock().returns({price})",
    f'test("answers what it was told")(lambda: expect(price("pear")).to_be({price}))',
    f'broken = mock().throws(TypeError("{pick(["out of stock", "no such item", "the shop is shut"])}"))',
    'test("throws what it was told")(lambda: broken())',
    f'test("can change its answer")(lambda: expect(price.returns({other})("pear")).to_be({other}))',
])
x, y = pick([[2, 3], [10, 5], [4, 4]])
put("main", "spy-on-a-method", "21_spy_check.py", [
    "from types import SimpleNamespace",
    "shop = SimpleNamespace(total=lambda a, b: a + b)",
    f'def adds(): spy = spy_on(shop, "total"); expect(shop.total({x}, {y})).to_be({x + y}); expect(spy).to_have_been_called_with({x}, {y})',
    'test("calls the real method and records it")(adds)',
    'def wrong(): spy = spy_on(shop, "total"); shop.total(1, 1); expect(spy).to_have_been_called_with(1, 2)',
    'test("says which calls it saw")(wrong)',
])
fake = pick([5, 60, 1234])
put("main", "replace-a-method", "22_replace_check.py", [
    "from types import SimpleNamespace",
    "clock = SimpleNamespace(now=lambda: 1000)",
    'def tidy(): spy = spy_on(clock, "now").returns(5); spy.restore(); expect(clock.now()).to_be(1000)',
    'test("puts the real one back by hand")(tidy)',
    f'def fake(): spy_on(clock, "now").returns({fake}); expect(clock.now()).to_be({fake})',
    'test("reads a fake time")(fake)',
    'test("reads the real time")(lambda: expect(clock.now()).to_be(1000))',
])
stuck = pick([1, 2, 3])
put("main", "restore-after-each-test", "23_restore_check.py", [
    "from types import SimpleNamespace",
    "clock = SimpleNamespace(now=lambda: 1000)",
    f'def fails(): spy_on(clock, "now").returns({stuck}); expect(clock.now()).to_be({stuck + 1})',
    'test("fails while the clock is fake")(fails)',
    'test("meets the real clock after a failure")(lambda: expect(clock.now()).to_be(1000))',
    'def twice(): spy_on(clock, "now").returns(1); spy_on(clock, "now").returns(2); expect(clock.now()).to_be(2)',
    'test("spies twice")(twice)',
    'test("still meets the real clock")(lambda: expect(clock.now()).to_be(1000))',
])

run(tail, "main", [])
run("a-summary-and-an-exit-code", "empty", [], "tr in a folder with no test files:")
run("a-summary-and-an-exit-code", "green", [], "tr in a folder where every test passes:")
words = pick([[fruit], [fruit, "two"], ["in", "a", "group"]])
run("pick-tests-by-name", "green", words, f"tr {' '.join(words)}:")
run("stop-at-the-first-failure", "bail", ["--bail"], "tr --bail:")
seed = pick(["7", "42", "2026", "31337"])
run("shuffle-with-a-seed", "order", ["--seed", seed], f"tr --seed {seed}:")
bad = pick(["x", "0", "-3", "1e3"])
run("shuffle-with-a-seed", "order", ["--seed", bad], f"tr --seed {bad}:")
shutil.rmtree(folder, ignore_errors=True)

# This step's lines in full; the rest folded into one line with a fingerprint. --all prints every line.
every = sys.argv[3:4] == ["--all"]
shown = [text for about, text in said if every or about in ("always", step)]
folded = [text for about, text in said if not (every or about in ("always", step))]
if every:
    print("all lines, printed with --all: never send this print, send the one without --all")
for text in shown:
    print(text)
if folded:
    digest = hashlib.sha256("\n".join(folded).encode()).hexdigest()[:8]
    print(f"{len(folded)} more lines (earlier steps' answers and the logs), fingerprint {digest}: to see them, add --all at the end of the check command")
