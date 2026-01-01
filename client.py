# my-client: an MCP client, written from nothing, with no library. It starts an MCP server as a child program
# and talks to it in JSON-RPC, one message a line. Start it with python client.py, then type help.
import base64
import json
import queue
import re
import subprocess
import sys
import threading
import time

# Read and write UTF-8 with plain line ends on every system, Windows too.
sys.stdin.reconfigure(encoding="utf-8")
sys.stdout.reconfigure(encoding="utf-8", newline="\n")
sys.stderr.reconfigure(encoding="utf-8", newline="\n")

# The commands the client knows, as help shows them.
HELP = [
    "connect <command>        start an MCP server: connect python .gitranks/server.py",
    "tools                    list the server's tools",
    'call <tool> [json]       call a tool: call add {"a": 2, "b": 3}',
    "resources                list the server's resources",
    "read <uri>               read a resource: read notes://todo",
    "prompts                  list the server's prompts",
    'prompt <name> [json]     get a prompt: prompt review {"code": "x = 1"}',
    "request <method> [json]  send any request: request ping",
    "timeout <seconds>        how long to wait for an answer: 10 at first",
    "disconnect               stop the server",
    "help                     this list",
    "exit                     stop the client",
]
# The versions of MCP this client speaks, newest first.
VERSIONS = ["2025-11-25", "2025-06-18"]
# What each list holds, by the command that lists it.
LISTS = {"tools": "tool", "resources": "resource", "prompts": "prompt"}
server = None
lines = queue.Queue()  # the server's lines not read yet, and None once it stopped
stopped = ""
next_id = 1
offers = {}
limit = 10000


# What a server sends is someone else's text: control characters show as escapes, and long lines are cut.
def say(text, log=False):
    line = re.sub(r"[\x00-\x1f\x7f]", lambda m: f"\\u{ord(m.group()):04x}", text)
    if len(line) > 200:
        line = f"{line[:200]}... ({len(line) - 200} more characters)"
    print(line, file=sys.stderr if log else sys.stdout, flush=True)


def first_word(text):
    return re.match(r"(\S*)\s*(.*)", text.strip(), re.S).groups()


def args(text):
    try:
        value = json.loads(text or "{}")
    except ValueError:
        value = None
    if isinstance(value, dict):
        return value
    raise RuntimeError('the arguments must be a JSON object, such as {"a": 2}')


def seconds():
    return str(limit // 1000) if limit % 1000 == 0 else str(limit / 1000)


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


def read_log(child):
    for raw in child.stderr:
        say(f"server log: {raw.decode('utf-8', 'replace').rstrip()}", True)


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
    deadline = time.monotonic() + limit / 1000
    while True:
        try:
            line = lines.get(timeout=max(0, deadline - time.monotonic()))
        except queue.Empty:
            # Tell the server to stop the work. initialize is the one request never cancelled: the server is let go instead.
            if method != "initialize":
                send({"method": "notifications/cancelled", "params": {"requestId": id, "reason": "timed out"}})
            raise RuntimeError(f"no answer to {method} in {seconds()}s, so the client gave up")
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
        if isinstance(msg, dict) and "method" in msg:
            heard(msg)


# A message the server sent on its own while we waited: a notification, or a request to answer.
def heard(msg):
    if "id" in msg:
        error = {"code": -32601, "message": f"Method not found: {msg['method']}"}
        return send({"id": msg["id"], **({"result": {}} if msg["method"] == "ping" else {"error": error})})
    params = msg.get("params") or {}
    if msg["method"] == "notifications/message":
        data = params.get("data")
        data = data if isinstance(data, str) else json.dumps(data, ensure_ascii=False, separators=(",", ":"))
        say(f"log {params.get('level')}{' from ' + params['logger'] if params.get('logger') else ''}: {data}")
    elif str(msg["method"]).endswith("/list_changed"):
        say(f"the server's {str(msg['method']).split('/')[1]} changed: list them again to see")
    else:
        say(f"the server sent {msg['method']}")


def connect(command):
    global server, lines, stopped, offers
    words = [quoted or plain for quoted, plain in re.findall(r'"([^"]*)"|(\S+)', command)]
    if not words:
        return say("connect needs a command: connect python .gitranks/server.py")
    disconnect()
    # python is the Python that runs this client, so the same command works on every system.
    program = sys.executable if words[0] in ("python", "python3", "py") else words[0]
    try:
        child = subprocess.Popen([program, *words[1:]], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    except OSError as error:
        return say(f"could not start {words[0]}: {'no such program' if isinstance(error, FileNotFoundError) else error}")
    server = child
    lines, stopped = queue.Queue(), ""
    threading.Thread(target=read_output, args=(child, lines), daemon=True).start()
    child.log = threading.Thread(target=read_log, args=(child,), daemon=True)
    child.log.start()
    offers = {}
    client_info = {"name": "my-client", "version": "1.0.0"}
    try:
        hello = request("initialize", {"protocolVersion": VERSIONS[0], "capabilities": {}, "clientInfo": client_info})
    except Exception as error:
        hello = {"failed": str(error)}
    if "failed" in hello or hello.get("protocolVersion") not in VERSIONS:
        say(hello.get("failed") or f"the server speaks MCP {hello.get('protocolVersion')}, which this client does not")
        return disconnect()
    send({"method": "notifications/initialized"})
    offers = hello.get("capabilities") or {}
    info = hello.get("serverInfo") or {}
    say(f"connected to {info.get('name', '?')} {info.get('version', '?')}, MCP {hello['protocolVersion']}")
    say(f"it offers: {', '.join(offers) or 'nothing'}")


# Close the server's input and wait for it to stop. One that does not stop in time is stopped.
def disconnect():
    global server
    child, server = server, None
    if not child:
        return
    try:
        child.stdin.close()
    except OSError:
        pass
    try:
        child.wait(timeout=limit / 1000)
        late = False
    except subprocess.TimeoutExpired:
        child.kill()
        child.wait()
        late = True
    child.log.join(1)  # the last lines of its log, if a program it started does not hold it open
    say(f"disconnected: the server did not stop in {seconds()}s, so the client stopped it" if late else "disconnected")


# Every page of a list: nextCursor says where the next page starts.
def list_all(what):
    if what not in offers:
        raise RuntimeError(f"this server offers no {what}")
    items, cursor = [], None
    while True:
        page = request(f"{what}/list", {"cursor": cursor} if isinstance(cursor, str) else {})
        items += page.get(what) or []
        cursor = page.get("nextCursor")
        if not isinstance(cursor, str):
            return items


# A piece of content: text is printed line by line, and anything else is named.
def show(block):
    block = block if isinstance(block, dict) else {}
    if isinstance(block.get("text"), str):
        for line in re.split(r"\r?\n", block["text"]):
            say(line)
    elif block.get("data") or block.get("blob"):
        size = len(base64.b64decode(str(block.get("data") or block.get("blob"))))
        say(f"[{block.get('type', 'blob')} {block.get('mimeType', '?')}, {size} bytes]")
    else:
        say(f"[{block.get('type')} {block.get('uri', '')}]")


def run(word, rest):
    global limit
    name, text = first_word(rest)
    if word == "help":
        for line in HELP:
            say(line)
    elif word == "connect":
        connect(rest)
    elif word == "disconnect":
        disconnect() if server else say("not connected")
    elif word == "request":
        say(f"result: {json.dumps(request(name, args(text)), ensure_ascii=False, separators=(',', ':'))}")
    elif word == "timeout":
        if not re.fullmatch(r"[0-9]{1,4}(\.[0-9]{1,3})?", rest) or not 0 < float(rest) <= 3600:
            return say("timeout takes seconds, from 0.001 to 3600: timeout 2.5")
        limit = round(float(rest) * 1000)
        say(f"timeout: {seconds()}s")
    elif word in LISTS:
        items = list_all(word)
        for item in items:
            names = list((item.get("inputSchema") or {}).get("properties") or {})
            names += [arg["name"] + ("*" if arg.get("required") else "") for arg in item.get("arguments") or []]
            if "uri" in item:
                say(f"{item['uri']} ({item.get('mimeType', '?')})")
            else:
                say(f"{item['name']}({', '.join(names)}): {item.get('description', '')}")
        say(f"1 {LISTS[word]}" if len(items) == 1 else f"{len(items) or 'no'} {LISTS[word]}s")
    elif word == "call":
        if not name:
            return say('call needs a tool: call add {"a": 2, "b": 3}')
        result = request("tools/call", {"name": name, "arguments": args(text)})
        if result.get("isError"):
            say("the tool failed:")
        for block in result.get("content") or []:
            show(block)
    elif word == "read":
        if "resources" not in offers:
            return say("this server offers no resources")
        for block in request("resources/read", {"uri": rest}).get("contents") or []:
            show(block)
    elif word == "prompt":
        if "prompts" not in offers:
            return say("this server offers no prompts")
        for message in request("prompts/get", {"name": name, "arguments": args(text)}).get("messages") or []:
            say(f"{message.get('role')}:")
            show(message.get("content"))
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
disconnect()
