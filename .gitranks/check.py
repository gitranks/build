# The quiet check of a step: it sends the chat lines made from the seed, a stand-in answers in the model's place
# from a script, and it prints what the chat said. It decides nothing: GitRanks compares the print.
import hashlib
import http.server
import json
import os
import re
import shutil
import socket
import socketserver
import subprocess
import sys
import tempfile
import threading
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
CHAT = os.path.abspath("chat.py")
folder = tempfile.mkdtemp(prefix="chat-check-")  # the chat runs here, so its files land here
PRINTED = os.path.join(folder, ".printed")  # what the chat prints
KEY = f"sk-{pick(['owl', 'fox', 'elk'])}-{n % 100000}"  # a made-up key, never to be printed
script, notes, asked, done = {}, [], {}, threading.Event()  # each message's answers, the stand-in's notes, how often each was asked


def answer(message, *answers):
    script[message] = list(answers)  # one for each time it is asked; the last one stays


def heard(ask, headers):
    last = ask["messages"][-1]
    words = " | ".join(str(last.get("content")).strip().split("\n"))
    return f"I got messages: {len(ask['messages'])}. The last, from {last.get('role')}, says: {words}"


def told(ask, headers):
    users = " / ".join(str(m.get("content")) for m in ask["messages"] if m.get("role") == "user")
    return f"I got messages: {len(ask['messages'])}. You told me: {users}"


def printed():
    with open(PRINTED, "rb") as f:
        return f.read()


# The stand-in for the model server: the script's next answer for the newest message it knows, model "stand-in".
class StandIn(http.server.BaseHTTPRequestHandler):
    def send(self, status, text, headers={}):
        self.send_response(status)
        for name, value in {"Content-Type": "application/json", **headers}.items():
            self.send_header(name, value)
        self.end_headers()
        self.wfile.write(text.encode())

    def do_POST(self):
        ask = json.loads(self.rfile.read(int(self.headers.get("Content-Length") or 0)) or "{}")
        if ask.get("model") != "stand-in":
            return self.send(404, json.dumps({"error": {"message": f'model "{ask.get("model")}" not found, try pulling it first'}}))
        users = [re.sub("</?text>", "", re.sub("</?text>", "", str(m.get("content")))) for m in ask["messages"] if m.get("role") == "user"]
        message = next((text for text in reversed(users) if text in script), None)
        answers = script.get(message, [heard])
        asked[message] = asked.get(message, 0) + 1
        reply = answers.pop(0) if len(answers) > 1 else answers[0]
        reply = reply(ask, self.headers) if callable(reply) else reply
        reply = {"text": reply} if isinstance(reply, str) else reply
        if "status" in reply:
            return self.send(reply["status"], reply["text"], reply.get("headers", {}))
        if reply.get("hang"):
            return done.wait()  # it says nothing: the chat must stop waiting by itself
        text, finish = reply.get("text", ""), "stop"
        most = ask.get("max_tokens")
        if isinstance(most, int) and 0 < most * 4 < len(text):
            text, finish = text[:most * 4], "length"
        usage = {"prompt_tokens": sum((len(str(m.get("content"))) + 3) // 4 for m in ask["messages"]), "completion_tokens": (len(text) + 3) // 4}
        if not ask.get("stream"):
            if reply.get("watch"):
                notes.append((message, "the stand-in: the request did not ask for a stream"))
            return self.send(200, json.dumps({"choices": [{"message": {"role": "assistant", "content": text}, "finish_reason": finish}], "usage": usage}))
        # Server-sent events: a comment, the words in pieces, why it ended, the tokens if asked, then [DONE].
        self.send(200, ": the stand-in is writing\n\n", {"Content-Type": "text/event-stream"})
        event = lambda data: self.wfile.write(f"data: {json.dumps(data)}\n\n".encode())  # noqa: E731
        pieces = re.split("(?<= )", text)
        before = len(printed())
        for i, piece in enumerate(pieces):
            line = f'data: {json.dumps({"choices": [{"delta": {"content": piece}}]})}\n\n'.encode()
            if i == 1 and reply.get("watch"):
                # Half of this line now, the rest once the first piece is on the screen, or after 2 seconds.
                self.wfile.write(line[:20])
                line = line[20:]
                seen = False
                for _ in range(200):
                    seen = pieces[0].strip().encode() in printed()[before:]
                    if seen:
                        break
                    time.sleep(0.01)
                notes.append((message, f"the stand-in sent {len(pieces)} pieces. The first was on the screen before the rest was sent: {'yes' if seen else 'no'}"))
            self.wfile.write(line)
            if reply.get("stall") and i == 1:
                return done.wait()  # it stops half way and says nothing more
        if reply.get("cut"):
            return  # the connection closes: no reason and no [DONE]
        event({"choices": [{"delta": {}, "finish_reason": finish}]})
        if (ask.get("stream_options") or {}).get("include_usage"):
            event({"choices": [], "usage": usage})
        self.wfile.write(b"data: [DONE]\n\n")

    def log_message(self, *args):
        pass


# A plain server: http.server's own looks its name up first, which is slow on some computers.
server = socketserver.ThreadingTCPServer(("127.0.0.1", 0), StandIn)
server.daemon_threads = True
server.handle_error = lambda *args: None  # quiet when a chat hangs up early
threading.Thread(target=server.serve_forever, args=(0.05,), daemon=True).start()
url = f"http://127.0.0.1:{server.server_address[1]}/v1"
with socket.socket() as spare:  # a free port, with no server on it
    spare.bind(("127.0.0.1", 0))
    nowhere = f"http://127.0.0.1:{spare.getsockname()[1]}/v1"
deadline = time.monotonic() + 25  # for all the chats together


def clean(text):
    # Addresses and the key differ on each computer, so the print names none. A control character shows as its code.
    for this, that in ((url, "the stand-in"), (nowhere, "a closed port"), (KEY, "(the key)")):
        text = text.replace(this, that)
    return re.sub("[\x00-\x09\x0b-\x1f\x7f-\x9f]", lambda found: f"<{ord(found.group()):02x}>", text)


def show(about, text):
    said.extend((about, line.rstrip()) for line in text.split("\n") if line.strip())


# Start the chat with the lines; print each it read ("you> " comes before each) as "> line", then its answer.
def session(title, lines, args=(), key=True):
    global deadline
    timeout = min(10, deadline - time.monotonic())
    if timeout < 0.5:  # out of time, or a chat before did not stop
        if deadline:
            said.append(("always", "the check ran out of time: the chat took too long to answer"))
        deadline = 0
        return
    env = {**os.environ, "PYTHONIOENCODING": "utf-8", "CHAT_API_KEY": KEY if key else ""}
    command = [sys.executable, CHAT, *args, "--url", url, "--model", "stand-in", "--quick"]
    # Files, not pipes: a program the chat started and left running can not keep the check waiting.
    with open(PRINTED, "wb") as out, tempfile.TemporaryFile() as err:
        try:
            code = subprocess.run(command, input="".join(f"{line}\n" for _, line in lines).encode(), stdout=out, stderr=err, timeout=timeout, env=env, cwd=folder).returncode
        except subprocess.TimeoutExpired:
            code = None
        err.seek(0)
        stderr = err.read().decode("utf-8", "replace")
    stdout = printed().decode("utf-8", "replace")
    if KEY in stdout:
        said.append(("always", "the chat printed the key from CHAT_API_KEY: a key must never be printed"))
    parts = clean(stdout).split("you> ")
    if not title:
        show("always", parts[0])  # the main chat's first lines are printed at every step
    read = min(len(parts) - 1, len(lines))
    for i, (about, line) in enumerate(lines[:read]):
        if about == "hidden":
            continue
        if title and (i == 0 or about != lines[i - 1][0]):
            said.append((about, title))
        said.append((about, f"> {line}".rstrip()))
        show(about, parts[i + 1])
        said.extend((about, note) for message, note in notes if line in (message, f"/extract {message}"))
    notes.clear()
    if read < len(lines) and code == 0:
        said.append((lines[read][0], "(the chat stopped there and read no more lines)"))
    crash = [line for line in stderr.splitlines() if line[:1].isalpha() and "Error" in line.split(":")[0]]
    if crash:  # with each path in it cut to its file's name
        said.append(("always", "the chat crashed: " + re.sub(r"""(['"])[^'"]*[\\/]([^\\/'"]*)\1""", r"\1\2\1", clean(crash[-1].strip()))))
    if code is None:
        deadline = 0
        said.append(("always", "the chat did not stop when its input ended, so the check stopped there"))
    elif code:
        said.append(("always", f"the chat stopped with code {code}"))


# The main chat: each step's lines in turn, each after a /reset the print leaves out.
main = []


def group(about, lines):
    main.extend([("hidden", "/reset"), *((about, line) for line in lines)])


group("read-messages", ["/help", "", pick(["hello", "hi there"]), pick(["/weather", "/joke", "/undo"])])
group("ask-the-model", [pick(["hey", "hi"]), pick(["what is 6 times 7?", "what is the capital of France?", "is water wet?"])])
name = pick(["Ada", "Grace", "Linus"])
answer(f"my name is {name}", told)
answer("what is my name?", told)
group("keep-the-conversation", [f"my name is {name}", "what is my name?", "/reset", "what is my name?"])


def first(ask, headers):
    return f"I got messages: {len(ask['messages'])}. The first, from {ask['messages'][0]['role']}, says: {ask['messages'][0]['content']}"


who = pick(["who are you?", "how should you answer?"])
answer(who, first)
group("a-system-prompt", [who, "/system", "/system " + pick(["Answer like a pirate.", "Answer in rhyme."]), who, "/reset", who])
crashed = pick(["tell me a joke", "write a poem"])
answer(crashed, {"status": 500, "text": '{"error": {"message": "the model crashed while loading"}}'})
gateway = pick(["what time is it?", "how are you?"])
answer(gateway, {"status": 502, "text": "Bad Gateway\n<html><body>the proxy got no answer</body></html>"})
empty = pick(["say nothing", "be quiet"])
answer(empty, {"status": 400, "text": '{"error": "the request is not valid: messages must alternate"}'})
answer("are you still there?", heard)
group("when-it-fails", [crashed, gateway, empty, "are you still there?"])
group("switch-the-model", ["/model", "/model " + pick(["llama9", "qwen-huge"]), "hello there", "/model stand-in", "hello again"])


def key_seen(ask, headers):
    got = headers.get("Authorization")
    if got == f"Bearer {KEY}":
        return "Yes: your key came, in the header Authorization: Bearer."
    return "A key came, but not the one you set." if got else "No: the request came with no key."


answer("do you see my key?", key_seen)
group("an-api-key", ["do you see my key?"])
story, opening = pick([("tell me a story", "Lanterns"), ("tell me about the night", "Fireflies"), ("describe the sky", "Stars")])
answer(story, {"text": f"{opening} glow in the dark, one by one, until the whole street is bright.", "watch": True})
cut = pick(["explain the stars", "explain the tides"])
answer(cut, {"text": "This answer stops in the mid", "cut": True})
group("stream-the-answer", [story, cut, "are you still there?"])
group("count-the-tokens", ["/usage", pick(["count this", "one more"]), "/usage"])
busy = pick(["are you busy?", "is it my turn?"])
too_many = {"status": 429, "text": '{"error": {"message": "too many requests"}}'}
answer(busy, {**too_many, "headers": {"Retry-After": pick(["3", "5", "7"])}}, {"status": 503, "text": '{"error": {"message": "the model is loading"}}'}, "Thanks for waiting.")
later = pick(["try much later", "is the line long?"])
answer(later, {**too_many, "headers": {"Retry-After": "120"}})
group("try-again-when-busy", [busy, later])


def settings_seen(ask, headers):
    got = [f"{name} {json.dumps(ask[name])}" for name in ("temperature", "top_p", "max_tokens", "seed", "stop") if name in ask]
    return f"I got: {', '.join(got) or 'no settings'}."


answer("which settings came?", settings_seen)
long = pick(["tell me everything", "say a lot"])
answer(long, "Here is everything I know about the sea and the sky.")
group("settings-for-each-request", ["/set temperature " + pick(["0.2", "0.7", "1"]), "which settings came?", "/set max_tokens 4", long, "/set max_tokens"])
talk = [f"the {nth} thing I want to say" for nth in ("first", "second", "third")]
for line in talk:
    answer(line, lambda ask, headers: f"I got messages: {len(ask['messages'])}. The first is from {ask['messages'][0]['role']}.")
group("trim-the-history", ["/budget", f"/budget {pick([40, 45])}", *talk, "/budget 3000"])
colour = pick(["red", "green", "blue"])
file = pick(["chat.json", "talk.json", "saved.json"])
answer(f"my favourite colour is {colour}", "I will remember that.")
group("save-the-conversation", [f"my favourite colour is {colour}", f"/save {file}", "/save no/such/folder/chat.json"])
paint = pick(["paint it red", "make it bright"])
answer(paint, "Here it is: \x1b[31mred\x1b[0m\rDone.")
trap = pick(["clear my screen", "hide this"])
answer(trap, {"status": 503, "text": json.dumps({"error": {"message": "busy \x1b[2J\x1b[H"}})})
group("show-only-text", [paint, trap])
main += [("read-messages", "/exit"), ("read-messages", "/help")]
session("", main)
try:
    with open(os.path.join(folder, file), encoding="utf-8") as f:
        saved = json.load(f)
    said.append(("save-the-conversation", f"{file} on disk: model {saved['model']}; messages from " + ", ".join(m["role"] for m in saved["messages"])))
except (OSError, ValueError, KeyError, TypeError):
    said.append(("save-the-conversation", f"{file} is not on disk as JSON"))
# One message: on Windows each refused try can take a second or two.
alone = [["when-it-fails", pick(["are you there?", "hello?"])]]
alone[0][0] = "try-again-when-busy"
alone.append(["count-the-tokens", "/usage"])
session("(another chat: its server is not there, and it has no key)", alone, ["--url", nowhere], key=False)
awake = pick(["are you awake?", "can you hear me?"])
answer(awake, {"hang": True})
halfway = pick(["tell me a long story", "count to a hundred"])
answer(halfway, {"text": "Once upon a time, far away, there lived a fox.", "stall": True})
session("(another chat, started with --timeout 0.5)", [("a-time-limit", awake), ("a-time-limit", halfway)], ["--timeout", "0.5"])
said.append(("a-time-limit", "the stand-in got the first message " + ("once" if asked.get(awake) == 1 else f"{asked.get(awake)} times")))
# The chat started again, to load what it saved, and two files that are not a saved conversation.
with open(os.path.join(folder, "broken.json"), "w") as f:
    f.write('{"model": "stand-in", "messages": [')
with open(os.path.join(folder, "other.json"), "w") as f:
    f.write('{"model": "stand-in", "messages": [{"role": "tool", "content": "hi"}]}')
answer("what is my favourite colour?", told)
loads = [f"/load {file}", "what is my favourite colour?", "/load broken.json", "/load other.json", "/load missing.json"]
session("(the chat, started again)", [("load-a-conversation", line) for line in loads])
done.set()
server.shutdown()
shutil.rmtree(folder, ignore_errors=True)

# What this step adds is printed whole. Every other line goes into one line with a fingerprint (a hash), so the
# print stays short. With --all, every line is printed, after a first line that says this print is only to look at.
every = sys.argv[3:4] == ["--all"]
shown = [text for about, text in said if every or about in ("always", step)]
rest = [text for about, text in said if not (every or about in ("always", step))]
if every:
    print("all lines, printed with --all: never send this print, send the one without --all")
for text in shown:
    print(text)
if rest:
    digest = hashlib.sha256("\n".join(rest).encode()).hexdigest()[:8]
    print(f"{len(rest)} more lines (earlier steps' answers and the logs), fingerprint {digest}: to see them, add --all at the end of the check command")
