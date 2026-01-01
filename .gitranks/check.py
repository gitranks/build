# The quiet check: it starts your client once and sends it commands made from the seed. The servers it connects
# to are ours: .gitranks/server.py, and a broken one. It prints what the client said and decides nothing:
# GitRanks compares the print with what it expects.
import hashlib
import os
import re
import subprocess
import sys
import tempfile

sys.stdout.reconfigure(encoding="utf-8", newline="\n")
step = sys.argv[1] if len(sys.argv) > 1 else ""
seed = re.sub(r"[^A-Za-z0-9]", "", sys.argv[2] if len(sys.argv) > 2 else "1") or "1"
n = 1
for ch in seed:
    n = (n * 31 + ord(ch)) % 2147483647


def pick(options):
    global n
    n = (n * 48271) % 2147483647 or 1
    return options[n % len(options)]


said = []  # each line to print, with the step it is about, or "always"
sent = []  # each command for the client, with the step it is about


def add(about, *commands):
    sent.extend((about, command) for command in commands)


S = f"python .gitranks/server.py --seed {seed}"

add("read-commands", "help", "", f"{pick(['fly', 'hello', 'list'])} away")
add("start-a-server", f"connect {pick(['nothing-here', 'no-such-server'])}", "connect", f"connect {S}")
add("send-a-request", "request ping", "request tools/list", f"request {pick(['tools/lst', 'hello', 'Ping'])}")
# A server that writes a line that is not JSON, then a line to its log, and stops.
BROKEN = f"python -c \"import sys; print('{pick(['hello', 'ready', 'started'])}'); print('example: broken', file=sys.stderr); sys.exit(3)\""
add("when-the-server-breaks", f"connect {BROKEN}", "request ping")
add("say-hello", f"connect {S} --old", f"connect {S}", "request logging/setLevel")
add("every-page", "tools")
a, b = pick([[2, 3], [40, 2], [-7, 12]])
add("call-a-tool", f'call add {{"a": {a}, "b": {b}}}', 'call add {"a": 1,', "call", f"request ping {pick(['[1, 2]', '7', 'null'])}")
add("pictures-and-links", f'call draw {{"shape": "{pick(["star", "moon", "cat"])}"}}')
add("when-a-tool-fails", f'call add {{"a": "{pick(["two", "2", "x"])}", "b": 2}}', f"call {pick(['subtract', 'ad', 'Add'])} {{}}")
add("a-time-limit", "timeout 0.2", "call sleep", f"timeout {pick(['5', '10', '20'])}", "call heard", f"timeout {pick(['soon', '0', '-1'])}")
add("messages-from-the-server", f'call countdown {{"from": {pick([2, 3, 4])}}}', "call launch", "call heard")
add("read-resources", "resources", "read notes://todo", "read pictures://dot", f"read notes://{pick(['done', 'old', 'x'])}")
code = pick(["x = 1", "print(x)", "let y = 2"])
add("get-prompts", "prompts", f'prompt review {{"code": "{code}", "focus": "{pick(["bugs", "names", "speed"])}"}}', "prompt review")
add("stop-it-cleanly", "disconnect")
# A server with tools alone, that does not stop when its input ends.
add("read-resources", f"connect {S} --minimal", "resources", "read notes://todo")
add("get-prompts", "prompts")
add("stop-it-cleanly", "timeout 0.2", "disconnect", "disconnect", "timeout 10")
add("text-you-can-not-trust", f"connect {S}", "tools")
add("stop-it-cleanly", "exit", "help")


# Start the client once and send it every command. It and the servers it starts get 20 seconds in all.
def start(lines):
    env = {**os.environ, "PYTHONIOENCODING": "utf-8"}
    # Files, not pipes: a program the client started and left running can not keep the check waiting.
    with tempfile.TemporaryFile() as out, tempfile.TemporaryFile() as err:
        try:
            code = subprocess.run([sys.executable, "client.py"], input="".join(line + "\n" for line in lines).encode(), stdout=out, stderr=err, timeout=20, env=env).returncode
        except subprocess.TimeoutExpired:
            code = None
        out.seek(0)
        err.seek(0)
        return out.read().decode("utf-8", "replace"), err.read().decode("utf-8", "replace"), code


# Before each step's commands goes a word the client does not know, #mark and a number: where its answer is
# printed shows where that step's answers start.
groups = []
lines = []
for about, command in sent:
    if not groups or groups[-1]["about"] != about:
        lines.append(f"#mark{len(groups)}")
        groups.append({"about": about, "commands": [], "printed": []})
    groups[-1]["commands"].append(command)
    lines.append(command)
out, err, code = start(lines)


# A control character the client printed as it came shows as ^ and a letter, such as ^[ for escape. An escape the
# client printed, such as \u001b, shows as U+001B: no backslash, so an agent copies it back as it is.
def visible(line):
    line = re.sub(r"[\x00-\x1f\x7f]", lambda m: "^" + chr(ord(m.group()) ^ 64), line)
    return re.sub(r"\\u([0-9a-fA-F]{4})", lambda m: "U+" + m.group(1).upper(), line)


at = 0
for line in out.split("\n"):
    mark = re.search(r"#mark(\d+)\b", line)
    if mark:
        at = int(mark.group(1))
    elif line.strip() and at < len(groups):
        groups[at]["printed"].append(visible(line.rstrip()))
if not groups:
    said.append(("what-you-will-build", "sent: nothing"))
    said.extend(("what-you-will-build", line.rstrip()) for line in out.split("\n") if line.strip())
for group in groups:
    said.append((group["about"], "sent: " + " | ".join(group["commands"])))
    said.extend((group["about"], line) for line in group["printed"][:12])
# What the client wrote to its standard error: the servers' logs, and the line of a crash, with its paths cut.
said.append(("show-the-server-log", "sent: no new command; here is the client's standard error, where the servers' logs go:"))
crash = [line for line in err.split("\n") if line[:1].isalpha() and "Error" in line.split(":")[0]]
for line in err.split("\n"):
    if "example: " in line:
        said.append(("show-the-server-log", visible(line.rstrip())))
if crash:
    cut = re.sub(r"""(['"])[^'"]*[\\/]([^\\/'"]*)\1""", r"\1\2\1", crash[-1].strip())
    said.append(("always", "the client crashed: " + re.sub(r"(?:[A-Za-z]:)?[\\/]\S*[\\/]([^\\/\s]+)", r"\1", cut)))
if code is None:
    said.append(("always", "the client did not stop when its input ended, so the check stopped it after 20 seconds"))
elif code != 0:
    said.append(("always", f"the client stopped with code {code}"))

# This step's lines in full; the rest folded into one line with a fingerprint. --all prints every line.
every = len(sys.argv) > 3 and sys.argv[3] == "--all"


def shown(line):
    return every or line[0] in ("always", step)


if every:
    print("all lines, printed with --all: never send this print, send the one without --all")
# A client that prints too much is cut: 250 characters a line, 12 lines and 1,700 characters for the step.
mine = [text if every or len(text) <= 250 else text[:250] + "..." for about, text in said if every or about == step]
if not every:
    kept, size = [], 0
    for text in mine[:12]:
        size += len(text) + 1
        if size > 1700:
            break
        kept.append(text)
    if len(kept) < len(mine):
        mine = kept[:11] + [f"{len(mine) - min(len(kept), 11)} more lines of this step, cut here"]
for text in mine:
    print(text)
if not every:
    for about, text in said:
        if about == "always":
            print(text)
other = [text for about, text in said if not shown((about, text))]
if other:
    digest = hashlib.sha256("\n".join(other).encode("utf-8")).hexdigest()[:8]
    print(f"{len(other)} more lines (earlier steps' answers and the logs), fingerprint {digest}: to see them, add --all at the end of the check command")
