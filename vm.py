# vm: a bytecode machine, and a compiler from a small language to its bytecode, written from nothing.
# You type run 1 + 2 * 3 and it answers 7. Start it with: python vm.py
import re
import sys

sys.stdin.reconfigure(encoding="utf-8", errors="replace", newline=None)  # a line ends at \n, \r or both
sys.stdout.reconfigure(encoding="utf-8", newline="\n")

# A mistake in what was typed or in the program: vm says it and goes on.
class VmError(Exception):
    pass

# Each instruction's fixed number, its opcode. An opcode from WIDE up has an operand.
CODES = {
    "add": 1, "print": 5, "push": 100,
}
WIDE = 100

# A program for the machine.
class Program:
    def __init__(self):
        self.list = []  # instructions, each a name and an operand

# A whole number, from its digits.
def number(text):
    if not re.fullmatch(r"-?[0-9]{1,15}", text):
        raise VmError(f"{text} is not a whole number of 15 digits at most")
    return int(text)

# Add one instruction to the program.
def emit(p, op, arg=0):
    p.list.append((op, arg))

# The assembler: text such as push 2; push 3; add, one instruction a line. At the prompt ; ends a line.
def assemble(text):
    p = Program()
    for line in text.split(";"):
        op, *rest = re.split("[ \t]+", line.strip(" \t"))
        if not op:
            continue
        if op not in CODES:
            raise VmError(f"no instruction {op}")
        wide = CODES[op] >= WIDE
        if len(rest) != (1 if wide else 0):
            raise VmError(f"{op} takes {'one number' if wide else 'nothing'} after it")
        emit(p, op, number(rest[0]) if wide else 0)
    return p

COMMANDS = {  # the commands, each given the rest of the line
    "asm": lambda text, said: ", ".join(f"{op} {arg}" if CODES[op] >= WIDE else op for op, arg in assemble(text).list) or "no instructions",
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
