# tr: a test runner, written from nothing, with no library.
# It runs the tests of every file whose name ends in _check.py. Start it in a folder with: python tr.py
import asyncio
import inspect
import json
import os
import re
import sys
import traceback
from contextlib import contextmanager

# Read and write UTF-8 with plain line ends on every system, Windows too.
sys.stdout.reconfigure(encoding="utf-8", newline="\n")
tests = []
groups = []


class Failure(Exception):
    """A failure the runner reports itself, such as expect's: it is shown as its message alone."""


# @test(name) adds the function below it to the list. A test file has test, and the rest, with no import.
def test(name, ms=1000, mode=""):
    def add(fn):
        names = [group["name"] for group in groups if group["name"]]
        tests.append({"name": " > ".join(names + [name]), "fn": fn, "groups": list(groups), "mode": mode, "ms": ms})
        return fn
    return add


test.skip = lambda name: test(name, mode="skip")
test.only = lambda name: test(name, mode="only")


# with describe(name): names a group. The tests added inside carry the group's name before their own.
@contextmanager
def describe(name):
    groups.append({"name": name, "before": [], "after": []})
    try:
        yield
    finally:
        groups.pop()


# A hook runs before or after each test of its group, and of every group inside it.
def before_each(fn):
    groups[-1]["before"].append(fn)
    return fn


def after_each(fn):
    groups[-1]["after"].append(fn)
    return fn


class mock:
    """A function that records the arguments of each call in calls, and answers what impl answers."""

    def __init__(self, impl=lambda *args: None):
        self.calls = []
        self.impl = impl

    def __call__(self, *args, **named):
        self.calls.append(list(args))
        return self.impl(*args, **named)

    def returns(self, value):
        self.impl = lambda *args: value
        return self

    def throws(self, error):
        def throw(*args):
            raise error

        self.impl = throw
        return self


restores = []


# A spy: the object's method becomes a mock that calls the real method, so each call is recorded.
def spy_on(thing, name):
    real = getattr(thing, name)
    spy = mock(real)
    setattr(thing, name, spy)
    spy.restore = lambda: setattr(thing, name, real)
    restores.append(spy.restore)
    return spy


# A value as JSON, the same in both languages: "a" with its quotes, [1,2], and nothing for a missing one.
MISSING = object()


def show(value):
    return "nothing" if value is MISSING else json.dumps(value, ensure_ascii=False, separators=(",", ":"), default=repr)


def same(got, want):
    return got == want and isinstance(got, bool) == isinstance(want, bool)  # True is not 1, as in TypeScript


def calls(count):
    return "1 call" if count == 1 else f"{count} calls" if count else "no calls"


# Where two values first differ, such as at .tags[1]: expected "b", received "c". Empty when they are equal.
def differ(got, want, at=""):
    if isinstance(got, list) and isinstance(want, list):
        pairs = [(f"[{k}]", *[x[k] if k < len(x) else MISSING for x in (got, want)]) for k in range(max(len(got), len(want)))]
    elif isinstance(got, dict) and isinstance(want, dict):
        pairs = [(f".{k}", got.get(k, MISSING), want.get(k, MISSING)) for k in [*got, *(k for k in want if k not in got)]]
    else:
        return "" if same(got, want) else (f"at {at}: " if at else "") + f"expected {show(want)}, received {show(got)}"
    for key, a, b in pairs:
        difference = differ(a, b, at + key)
        if difference:
            return difference
    return ""


# expect(got).to_be(want) raises a Failure that says what was expected and what came.
class expect:
    def __init__(self, got):
        self.got = got

    def to_be(self, want):
        if not same(self.got, want):
            raise Failure(f"expected {show(want)}, received {show(self.got)}")

    def to_equal(self, want):
        difference = differ(self.got, want)
        if difference:
            raise Failure(difference)

    def to_have_been_called_times(self, times):
        if len(self.got.calls) != times:
            raise Failure(f"expected {calls(times)}, received {calls(len(self.got.calls))}")

    def to_have_been_called_with(self, *args):
        if any(not differ(call, list(args)) for call in self.got.calls):
            return
        raise Failure(f"expected a call with {show(list(args))}, received {show(self.got.calls) if self.got.calls else 'no calls'}")


# What a test file can use with no import. Each file runs with its own copy of these names.
given = {
    "test": test,
    "expect": expect,
    "describe": describe,
    "before_each": before_each,
    "after_each": after_each,
    "mock": mock,
    "spy_on": spy_on,
}

# The words after tr that are not flags, such as tr adds: only tests whose full name holds them run.
args = sys.argv[1:]
# --seed 42 shuffles the tests of each file: the same seed gives the same order, here and in TypeScript.
seed = ""
if "--seed" in args:
    at = args.index("--seed")
    seed = (args[at + 1 : at + 2] or [""])[0]
    del args[at : at + 2]
    if not re.fullmatch(r"[1-9][0-9]{0,8}", seed):
        print("usage: --seed <a whole number, such as 42>")
        sys.exit(2)
n = int(seed or 0)


def shuffle():
    global n
    for i in range(len(tests) - 1, 0, -1):
        n = n * 48271 % 2147483647
        j = n % (i + 1)
        tests[i], tests[j] = tests[j], tests[i]


wanted = " ".join(arg for arg in args if not arg.startswith("--"))
bail = "--bail" in args

# Every file under this folder whose name ends in _check.py, with / between folders, sorted: the same order on every
# machine. Folders whose names start with a dot or with __, such as __pycache__, are skipped.
files = []
for folder, folders, names in os.walk("."):
    folders[:] = [name for name in folders if not name.startswith((".", "__"))]
    files += [os.path.relpath(os.path.join(folder, name)).replace(os.sep, "/") for name in names if name.endswith("_check.py")]
files.sort()

# Print a line under its file's path, which comes once, before the file's first line.
shown = ""


def say(path, line):
    global shown
    if shown != path:
        shown = path
        print(path)
    print("  " + line)


# Where the error came from: the last line of its traceback in the test file, as path:line.
def where(error, path):
    lines = [frame.lineno for frame in traceback.extract_tb(error.__traceback__) if frame.filename == path]
    return f" ({path}:{lines[-1]})" if lines else ""


# Why a test failed, in one line.
def why(error, path):
    return (str(error) if isinstance(error, Failure) else f"{type(error).__name__}: {error}") + where(error, path)


# Run a test or a hook. An async one gives back a coroutine, which runs to its end on an event loop of its own.
# A coroutine that has not ended within its time is cancelled, and fails with a Failure.
def call(fn, ms):
    result = fn()
    if inspect.iscoroutine(result):
        asyncio.run(within(result, ms))


async def within(coroutine, ms):
    task = asyncio.ensure_future(coroutine)
    done, _ = await asyncio.wait({task}, timeout=ms / 1000)
    if not done:
        task.cancel()
        raise Failure(f"timed out after {ms} ms")
    return task.result()  # raises the test's own error, if it had one


passed = 0
failed = 0
skipped = 0
if seed:
    print(f"shuffled with seed {seed}")

# Load each file: it adds its tests to the list, which then holds that file's tests alone.
for path in files:
    if bail and failed:
        break
    tests.clear()
    groups[:] = [{"name": "", "before": [], "after": []}]
    with open(path, encoding="utf-8") as source:
        code = source.read()
    try:
        exec(compile(code, path, "exec"), dict(given))
    except Exception as error:
        failed += 1
        say(path, f"fail could not load: {why(error, path)}")
        continue
    if seed:
        shuffle()
    only = any(t["mode"] == "only" for t in tests)
    for t in tests:
        if bail and failed:
            break
        if wanted not in t["name"]:
            continue
        if t["mode"] == "skip" or (only and t["mode"] != "only"):
            skipped += 1
            say(path, f"skip {t['name']}")
            continue
        failure = ""
        try:
            for group in t["groups"]:
                for hook in group["before"]:
                    call(hook, t["ms"])
            call(t["fn"], t["ms"])
        except Exception as error:
            failure = why(error, path)
        # The after hooks run even when the test failed, the innermost group's first.
        for group in reversed(t["groups"]):
            for hook in group["after"]:
                try:
                    call(hook, t["ms"])
                except Exception as error:
                    failure = failure or why(error, path)
        # Every spy of the test is put back, the last one first, so the next test meets the real methods.
        while restores:
            restores.pop()()
        if failure:
            failed += 1
        else:
            passed += 1
        say(path, f"fail {t['name']}: {failure}" if failure else f"pass {t['name']}")
if bail and failed:
    print("stopped at the first failure (--bail)")

# The counts that are not zero, then an exit code a script or CI can read: 1 when a test failed or none ran.
counts = [count for count in [f"{passed} passed", f"{failed} failed", f"{skipped} skipped"] if not count.startswith("0 ")]
print(", ".join(counts) or "no tests found")
sys.exit(1 if failed or not (passed or skipped) else 0)
