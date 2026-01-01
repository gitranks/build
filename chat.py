# chat: a chat client for a model, written from nothing. Start it: python3 chat.py (py chat.py on Windows)
import json
import sys
import urllib.request

# Read and write UTF-8 with plain line ends on every system, Windows too.
sys.stdin.reconfigure(encoding="utf-8")
sys.stdout.reconfigure(encoding="utf-8", newline="\n")


# The model server and the model: Ollama here, unless --url and --model say another.
def option(name, fallback):
    at = sys.argv.index(name) if name in sys.argv else 0
    return sys.argv[at + 1] if 0 < at < len(sys.argv) - 1 and sys.argv[at + 1] else fallback


SERVER = option("--url", "http://127.0.0.1:11434/v1")
MODEL = option("--model", "qwen2.5:3b")

HELP = "\n".join([
    "/help            this list",
    "/reset           forget the conversation",
    "/system [text]   show or change the system prompt",
    "/exit            stop the chat",
])
# The conversation, sent whole with each new message. First the system prompt: what the model reads first.
messages = [{"role": "system", "content": "You are a helpful assistant. Answer in a few short sentences."}]


# Send a request to the model server, and give back its response.
def post(body):
    headers = {"Content-Type": "application/json"}
    request = urllib.request.Request(SERVER + "/chat/completions", json.dumps(body).encode(), headers)
    return urllib.request.build_opener(urllib.request.ProxyHandler({})).open(request)  # never through a proxy


# Send messages to the model, and give back its answer.
def ask(sent):
    with post({"model": MODEL, "messages": sent}) as response:
        return json.load(response)["choices"][0]["message"]["content"]


def turn(text):
    messages.append({"role": "user", "content": text})
    answer = ask(messages)
    messages.append({"role": "assistant", "content": answer})
    print(answer)


def line():
    print("you> ", end="", flush=True)
    return sys.stdin.readline() or None


print(f"chat: ready, model {MODEL}. Type a message, or /help for the commands.")
while (said := line()) is not None:
    text = said.strip()
    command = text.split(" ")[0]
    rest = text[len(command):].strip()
    if command == "/exit":
        break
    if command == "/help":
        print(HELP)
    elif command == "/reset":
        messages = [messages[0]]
        print("chat: the conversation is forgotten.")
    elif command == "/system":
        if rest:
            messages[0]["content"] = rest
        print(f"chat: the system prompt is{' now' if rest else ''}: {messages[0]['content']}")
    elif command.startswith("/"):
        print(f"chat: there is no command {command}. Type /help for the list.")
    elif text:
        turn(text)
