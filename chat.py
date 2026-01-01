# chat: a chat client for a model, written from nothing. Start it: python3 chat.py (py chat.py on Windows)
import sys

# Read and write UTF-8 with plain line ends on every system, Windows too.
sys.stdin.reconfigure(encoding="utf-8")
sys.stdout.reconfigure(encoding="utf-8", newline="\n")

HELP = "\n".join([
    "/help            this list",
    "/exit            stop the chat",
])


def line():
    print("you> ", end="", flush=True)
    return sys.stdin.readline() or None


print("chat: ready. Type a message, or /help for the commands.")
while (said := line()) is not None:
    text = said.strip()
    command = text.split(" ")[0]
    if command == "/exit":
        break
    if command == "/help":
        print(HELP)
    elif command.startswith("/"):
        print(f"chat: there is no command {command}. Type /help for the list.")
    elif text:
        print(f"chat: no model yet, so nothing answers this: {text}")
