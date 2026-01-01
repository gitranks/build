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
    "sub": 2,
    "mul": 3, "div": 4,
}
WIDE = 100
SYMBOLS = {  # each operator and its instruction
    "+": "add", "-": "sub",
    "*": "mul", "/": "div",
}
LIMIT = 2**53 - 1  # the largest whole number a JavaScript number holds exactly

# A program for the machine.
class Program:
    def __init__(self):
        self.list = []  # instructions, each a name and an operand

# A whole number, from its digits.
def number(text):
    if not re.fullmatch(r"-?[0-9]{1,15}", text):
        raise VmError(f"{text} is not a whole number of 15 digits at most")
    return int(text)

# A whole number that both languages hold exactly.
def checked(n):
    if abs(n) > LIMIT:
        raise VmError("number too big")
    return n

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

# The compiler writes bytecode as it reads the program: one pass, no tree.
def compile(source):
    p = Program()
    # Tokens: a number, a name, <= and the like, or any other character.
    tokens = re.findall(r"[0-9]+|[A-Za-z_][A-Za-z_0-9]*|[=!<>]=|[^ \t]", source) + ["the end"]
    i = 0
    def peek():
        return tokens[i] if i < len(tokens) else None
    def take():
        nonlocal i
        i += 1
        return tokens[i - 1]
    def accept(token):
        return peek() == token and take() == token
    def expect(token):
        if not accept(token):
            raise VmError(f"expected {token} but found {peek()}")

    depth = 0
    def nested(inner):
        nonlocal depth
        depth += 1
        if depth > 40:
            raise VmError("too deeply nested")
        inner()
        depth -= 1

    # An operand, then each operator of ops and the operand after it, left to right.
    def binary(ops, operand):
        operand()
        while peek() in ops:
            op = SYMBOLS[take()]
            operand()
            emit(p, op)
    def expression():
        binary(["+", "-"], product)
    def product():
        binary(["*", "/"], primary)
    def primary():
        token = take()
        if token[0] in "0123456789":
            emit(p, "push", number(token))
        elif token == "(":
            nested(expression)
            expect(")")
        else:
            raise VmError(f"expected a value but found {token}")

    expression()
    if peek() != "the end":
        raise VmError(f"expected the end but found {peek()}")
    emit(p, "print")
    return p

# One operator on two numbers: a was under b on the stack.
def operate(name, a, b):
    if name == "add":
        return checked(a + b)
    if name == "sub":
        return checked(a - b)
    if name == "mul":
        return checked(a * b)
    if b == 0:
        raise VmError("division by zero")
    return a // b  # rounded down: 7 / 2 is 3, and -7 / 2 is -4

# The machine: it runs the instructions one after another, on a stack of numbers.
def execute(p, said):
    stack = []
    def pop():
        if not stack:
            raise VmError("the stack is empty")
        return stack.pop()

    for name, arg in p.list:
        if name == "push":
            stack.append(arg)
        elif name == "print":
            said.append(str(pop()))
        else:
            b = pop()
            stack.append(operate(name, pop(), b))

COMMANDS = {  # the commands, each given the rest of the line
    "asm": lambda text, said: execute(assemble(text), said),
    "run": lambda text, said: execute(compile(text), said),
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
