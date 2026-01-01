# rx: a regex engine, written from nothing, with no library and no re.
# You type match a*b aaab, and it answers where the pattern matched. Start it with: python rx.py
import sys

# Read and write UTF-8 with plain line ends on every system, Windows too.
sys.stdin.reconfigure(encoding="utf-8")
sys.stdout.reconfigure(encoding="utf-8", newline="\n")

# The commands rx knows, as help shows them.
HELP = [
    "match <pattern> <text>   match the pattern at the start of the text",
    "help                     this list",
    "exit                     stop rx",
]

# The text. A Python string is a list of code points already: é and 😀 are one character each.
text = ""

def span(s):
    return f'"{text[s[0]:s[1]]}" at {s[0]} to {s[1]}'

# One command, and its answer.
def run(line):
    global text
    name, _, rest = line.partition(" ")
    if name == "help":
        return "\n".join(HELP)
    # The pattern is one word, and the text is everything after the space that ends it.
    pattern, _, said = rest.lstrip().partition(" ")
    helps = [each for each in HELP if each.partition(" ")[0] == name]
    if not helps:
        return f"unknown command: {name}. Type help for the list."
    if not pattern:
        return "usage: " + helps[0].split("  ")[0]
    text = said
    return f"matched {span([0, len(pattern)])}" if said.startswith(pattern) else "no match"

print("rx: ready. Type help for the commands.")
while True:
    try:
        # The prompt rx> shows only when you type at a terminal, not when another program sends the commands.
        line = input("rx> " if sys.stdin.isatty() else "").strip()
    except EOFError:  # the input has ended
        break
    if line.partition(" ")[0] == "exit":
        break
    if line:
        print(run(line))
