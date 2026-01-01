# vm: a bytecode machine, and a compiler from a small language to its bytecode, written from nothing.
# You type run 1 + 2 * 3 and it answers 7. Start it with: python vm.py
import sys

sys.stdin.reconfigure(encoding="utf-8", errors="replace", newline=None)  # a line ends at \n, \r or both
sys.stdout.reconfigure(encoding="utf-8", newline="\n")

# A mistake in what was typed or in the program: vm says it and goes on.
class VmError(Exception):
    pass

COMMANDS = {  # the commands, each given the rest of the line
}

# Answer one line typed at the prompt, with one line.
def answer(line):
    command = line.split(" ")[0]
    said = []  # what the program printed, or its trace
    try:
        if command == "help":
            return "commands: " + ", ".join([*COMMANDS, "help", "exit"])
        if command not in COMMANDS:
            raise VmError(f"unknown command {command}, type help")
        return COMMANDS[command](line[len(command) :], said) or ", ".join(said) or "nothing printed"
    except VmError as error:
        return ", ".join([*said, f"error: {error}"])

print("vm: ready. Type help for the commands.")
while True:
    try:
        line = input("vm> " if sys.stdin.isatty() else "").strip(" \t")  # the prompt, only at a terminal
    except EOFError:  # the input has ended
        break
    if line == "exit":
        break
    if line:
        print(answer(line))
