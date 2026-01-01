# The quiet check: it runs the limiter on commands made from the seed and prints each answer. GitRanks compares.
import hashlib
import os
import re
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
READY = "limiter: ready. Type help for the commands."


def cut(line):
    line = re.sub(r"""(['"])[^'"]*[\\/]([^\\/'"]*)\1""", r"\1\2\1", line)
    return re.sub(r"(?:[A-Za-z]:)?[\\/]\S*[\\/]([^\\/\s]+)", r"\1", line)


# Run the limiter once on these lines. All runs share 20 seconds, and a limiter that hangs ends the check.
deadline = time.monotonic() + 20
stopped = False


def start(lines):
    global stopped
    if stopped:
        return None
    timeout = min(10, deadline - time.monotonic())
    if timeout < 0.5:
        stopped = True
        said.append(("always", "the check ran out of time: the limiter took too long to answer"))
        return None
    sent = "".join(line + "\n" for line in lines).encode()
    env = {**os.environ, "PYTHONIOENCODING": "utf-8"}
    # Files, not pipes: a program the limiter started and left running can not keep the check waiting.
    with tempfile.TemporaryFile() as out, tempfile.TemporaryFile() as err:
        try:
            code = subprocess.run([sys.executable, "limiter.py"], input=sent, stdout=out, stderr=err, timeout=timeout, env=env).returncode
        except subprocess.TimeoutExpired:
            code = None
        out.seek(0)
        err.seek(0)
        stdout, stderr = out.read().decode("utf-8", "replace"), err.read().decode("utf-8", "replace")
    # A crash's line, with each path in it cut to its file's name.
    crash = [line for line in stderr.splitlines() if line[:1].isalpha() and "Error" in line.split(":")[0]]
    if crash:
        said.append(("always", "the limiter crashed: " + cut(crash[-1].strip())))
    if code is None:
        stopped = True
        said.append(("always", "the limiter did not stop when its input ended, so the check stopped there"))
    elif code != 0:
        said.append(("always", f"the limiter stopped with code {code}"))
    return [line.rstrip() for line in stdout.splitlines() if line.strip()]


# A run whose every printed line is shown as it is, after the lines it was sent.
def alone(about, lines):
    printed = start(lines)
    if printed is None:
        return
    said.append((about, "sent: " + (" | ".join(lines) or "nothing")))
    for line in printed[:12]:
        said.append((about, line))


alone("what-you-will-build", [])
alone("read-commands", ["help", "", pick(["fly", "hello", "throttle"]) + " away", "exit", "help"])

# This step's lines in full; the rest folded into one line with a fingerprint. --all prints every line.
every = sys.argv[3:4] == ["--all"]
shown = [text for about, text in said if every or about in ("always", step)]
other = [text for about, text in said if not (every or about in ("always", step))]
if every:
    print("all lines, printed with --all: never send this print, send the one without --all")
for text in shown:
    print(text)
if other:
    digest = hashlib.sha256("\n".join(other).encode()).hexdigest()[:8]
    print(f"{len(other)} more lines (earlier steps' answers and the logs), fingerprint {digest}: to see them, add --all at the end of the check command")
