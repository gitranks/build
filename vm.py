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
    "load": 101, "store": 102,
    "lt": 7, "le": 8, "gt": 9, "ge": 10, "eq": 11, "ne": 12,
    "jump": 103, "jump_if_false": 104,
    "ret": 13, "call": 105,
    "pop": 6,
    "add_const": 106,
    "tail_call": 107,
}
WIDE = 100
NAMES = {code: name for name, code in CODES.items()}  # each opcode back to its name
SYMBOLS = {  # each operator and its instruction
    "+": "add", "-": "sub",
    "*": "mul", "/": "div",
    "<": "lt", "<=": "le", ">": "gt", ">=": "ge", "==": "eq", "!=": "ne",
}
LIMIT = 2**53 - 1  # the largest whole number a JavaScript number holds exactly
MOST = 100000  # instructions a run may take: an endless loop stops
DEEPEST = 100  # the calls one run may have inside each other

# A program for the machine.
class Program:
    def __init__(self):
        self.code = []  # its bytecode: numbers from 0 to 255
        self.constants = []  # the numbers push puts on the stack
        self.places = {}  # each number's place in constants
        self.last = 0  # the offset of the last instruction written

# A call's frame: its return address and its own slots.
class Frame:
    def __init__(self, ret):
        self.ret = ret
        self.locals = {}  # its slots, each 0 until it is stored

faster = True  # the compiler shortens the bytecode; compare turns it off once
place = ""  # where the machine is, for an error: the offset and the instruction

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

# The number's place in the constant pool, where each number is once.
def constant(p, value):
    if value not in p.places:
        p.places[value] = len(p.constants)
        p.constants.append(value)
    return p.places[value]

# Add one instruction to the program.
def emit(p, op, arg=0):
    p.last = len(p.code)
    p.code.append(CODES[op])
    if CODES[op] >= WIDE:
        p.code += two(arg)

# An operand as two bytes, high byte first: 300 is 1 and 44 (1 * 256 + 44).
def two(n):
    if n < 0 or n > 65535:
        raise VmError(f"{n} does not fit in two bytes")
    return [n >> 8, n & 255]

# Back-patching: the jump at offset at goes to here, now that here is known.
def patch(p, at):
    p.code[at + 1 : at + 3] = two(len(p.code))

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
        emit(p, op, constant(p, number(rest[0])) if op == "push" else number(rest[0]) if wide else 0)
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
    def is_name(token):
        return re.fullmatch(r"[A-Za-z_][A-Za-z_0-9]*", token) is not None

    names = {}  # the variables being compiled, each with its slot
    fns = {}  # each function's offset and how many parameters
    inside = False  # the compiler is inside a function

    # A jump to a place not known yet: patch fills it in later.
    def jump_ahead(op):
        at = len(p.code)
        emit(p, op, 0)
        return at
    def block():
        expect("{")
        nested(lambda: statements("}"))

    # Statements, up to the end or a block's }. A ; between two is allowed, not needed.
    def statements(end):
        while not accept(end):
            if peek() == "the end":
                raise VmError(f"expected {end} but found the end")
            if not accept(";"):
                statement()
    def statement():
        nonlocal names, inside
        if accept("if"):
            expression()
            skip = jump_ahead("jump_if_false")
            block()
            if not accept("else"):
                return patch(p, skip)
            end = jump_ahead("jump")
            patch(p, skip)
            block()
            return patch(p, end)
        if accept("while"):
            top = len(p.code)
            expression()
            done = jump_ahead("jump_if_false")
            block()
            emit(p, "jump", top)
            return patch(p, done)
        if accept("fn"):
            over = jump_ahead("jump")  # the function runs only when called: jump over it
            name = take()
            if not is_name(name):
                raise VmError(f"expected a name but found {name}")
            outer = names, inside  # a function inside a function works too
            names, inside = {}, True
            expect("(")
            while not accept(")"):
                if names:
                    expect(",")
                param = take()
                if not is_name(param) or param in names:
                    raise VmError(f"expected a new name but found {param}")
                names[param] = len(names)
            fns[name] = (len(p.code), len(names))
            # the arguments, last on top, off the stack into their slots
            for slot in range(len(names) - 1, -1, -1):
                emit(p, "store", slot)
            block()
            emit(p, "push", constant(p, 0))  # a function that ends with no return gives 0
            emit(p, "ret")
            names, inside = outer
            return patch(p, over)
        if accept("return"):
            if not inside:
                raise VmError("return is only for inside a function")
            expression()
            # A tail call: the last thing the function does, so it can take over this frame.
            if faster and p.code[p.last] == CODES["call"]:
                p.code[p.last] = CODES["tail_call"]
            return emit(p, "ret")
        if is_name(peek()) and tokens[i + 1] == "=":
            name = take()
            take()
            expression()
            names.setdefault(name, len(names))  # a new variable takes the next slot
            return emit(p, "store", names[name])
        expression()
        emit(p, "pop" if inside else "print")  # a value alone is printed; in a function, dropped

    # An operand, then each operator of ops and the operand after it, left to right.
    def binary(ops, operand):
        start = len(p.code)
        operand()
        while peek() in ops:
            op = SYMBOLS[take()]
            mid = len(p.code)
            operand()
            if fold(start, mid, op):
                continue
            # push k, add becomes add_const k: one dispatch, not two.
            if faster and op == "add" and len(p.code) - mid == 3 and p.code[mid] == CODES["push"]:
                p.code[mid] = CODES["add_const"]
            else:
                emit(p, op)

    # Constant folding: two known numbers are worked out once, at compile time.
    def fold(start, mid, op):
        end = len(p.code)
        if not faster or mid - start != 3 or end - mid != 3:
            return False
        if p.code[start] != CODES["push"] or p.code[mid] != CODES["push"]:
            return False
        try:
            value = operate(op, p.constants[decode(p.code, start)[1]], p.constants[decode(p.code, mid)[1]])
        except VmError:
            return False  # such as 1 / 0: left for the machine to say
        del p.code[start:]
        emit(p, "push", constant(p, value))
        return True
    def expression():
        binary(["<", "<=", ">", ">=", "==", "!="], sum_)
    def sum_():
        binary(["+", "-"], product)
    def product():
        binary(["*", "/"], primary)
    def primary():
        token = take()
        if token[0] in "0123456789":
            emit(p, "push", constant(p, number(token)))
        elif token == "(":
            nested(expression)
            expect(")")
        elif token in fns and accept("("):
            at, params = fns[token]
            count = 0
            while not accept(")"):
                if count:
                    expect(",")
                nested(expression)
                count += 1
            if count != params:
                raise VmError(f"wrong number of arguments for {token}")
            emit(p, "call", at)
        elif token in names:
            emit(p, "load", names[token])
        elif is_name(token):
            raise VmError(f"{token} is not defined")
        else:
            raise VmError(f"expected a value but found {token}")

    statements("the end")
    if faster:
        shorten_jumps(p)
    return p

# A jump to a jump goes straight to where that one goes.
def shorten_jumps(p):
    pc = 0
    while pc < len(p.code):
        name, arg, following = decode(p.code, pc)
        if name in ("jump", "jump_if_false"):
            to = arg
            for _ in range(10):
                if to >= len(p.code) or p.code[to] != CODES["jump"]:
                    break
                to = decode(p.code, to)[1]
            p.code[pc + 1 : pc + 3] = two(to)
        pc = following

# One operator on two numbers: a was under b on the stack.
def operate(name, a, b):
    if name == "add":
        return checked(a + b)
    if name == "sub":
        return checked(a - b)
    if name == "mul":
        return checked(a * b)
    if name == "div":
        if b == 0:
            raise VmError("division by zero")
        return a // b  # rounded down: 7 / 2 is 3, and -7 / 2 is -4
    # 1 for true and 0 for false: the machine has whole numbers only.
    if name == "lt":
        return int(a < b)
    if name == "le":
        return int(a <= b)
    if name == "gt":
        return int(a > b)
    if name == "ge":
        return int(a >= b)
    if name == "eq":
        return int(a == b)
    return int(a != b)

# The instruction at offset pc: its name, its operand, and the next offset.
def decode(code, pc):
    name = NAMES.get(code[pc])
    if name is None:
        raise VmError(f"bad opcode {code[pc]}")
    if CODES[name] >= WIDE and pc + 3 > len(code):
        raise VmError("the operand is cut short")
    if CODES[name] < WIDE:
        return name, 0, pc + 1
    return name, code[pc + 1] * 256 + code[pc + 2], pc + 3

# An instruction as text, as the assembler reads it.
def show(p, name, arg):
    if name == "push":
        return f"push {p.constants[arg]}"
    if name == "add_const":
        return f"add_const {p.constants[arg]}"
    return f"{name} {arg}" if CODES[name] >= WIDE else name

# The machine: it runs the instructions one after another, on a stack of numbers.
# watch, when given, sees each instruction and the stack after it.
def execute(p, said, watch=None):
    global place
    stack = []
    def pop():
        if not stack:
            raise VmError("the stack is empty")
        return stack.pop()

    frames = [Frame(0)]  # the top level's frame

    # A constant from the pool. Bytecode by hand can point past its end.
    def pooled(k):
        if k >= len(p.constants):
            raise VmError(f"bad operand {k}")
        return p.constants[k]

    ran = 0
    pc = 0
    while pc < len(p.code):
        place = f"at {pc}"
        name, arg, pc = decode(p.code, pc)
        place += f" {name}"
        ran += 1
        if ran > MOST:
            raise VmError(f"stopped after {MOST} instructions")
        frame = frames[-1]
        if name == "push":
            stack.append(pooled(arg))
        elif name == "print":
            said.append(str(pop()))
        elif name == "load":
            stack.append(frame.locals.get(arg, 0))
        elif name == "store":
            frame.locals[arg] = pop()
        elif name == "jump":
            pc = arg
        elif name == "jump_if_false":
            pc = arg if pop() == 0 else pc
        elif name == "call":
            if len(frames) > DEEPEST:
                raise VmError(f"more than {DEEPEST} calls inside each other")
            frames.append(Frame(pc))  # a new frame: the return address, its own slots
            pc = arg
        # back to the return address, and the frame is gone. At the top level, the end.
        elif name == "ret":
            pc = frames.pop().ret if len(frames) > 1 else len(p.code)
        elif name == "pop":
            pop()
        elif name == "add_const":
            stack.append(operate("add", pop(), pooled(arg)))
        elif name == "tail_call":
            frame.locals = {}  # the same frame, new slots
            pc = arg
        else:
            b = pop()
            stack.append(operate(name, pop(), b))
        if watch:
            watch(name, arg, stack)

# The bytecode in hexadecimal, two digits a byte.
def hexes(p):
    hex_ = " ".join(f"{byte:02x}" for byte in p.code) or "none"
    return f"constants {' '.join(map(str, p.constants)) or 'none'}, code {hex_}"

# The disassembler: the bytes back as instructions, each after its offset.
def dis(p):
    lines = []
    pc = 0
    while pc < len(p.code):
        name, arg, following = decode(p.code, pc)
        lines.append(f"{pc} {show(p, name, arg)}")
        pc = following
    return ", ".join(lines) or "no instructions"

# The stack after each instruction: the first 12, then how many more.
def trace(p, said):
    more = 0
    def watch(name, arg, stack):
        nonlocal more
        if len(said) < 12:
            said.append(f"{show(p, name, arg)} [{' '.join(map(str, stack))}]")
        else:
            more += 1
            said[12:] = [f"and {more} more"]

    execute(p, [], watch)

# The instructions a run takes, by name, the most used first.
def stats(p):
    counts = {}
    def watch(name, arg, stack):
        counts[name] = counts.get(name, 0) + 1

    execute(p, [], watch)
    total = sum(counts.values())
    ranked = sorted(counts.items(), key=lambda item: (-item[1], item[0]))
    if not total:
        return "nothing ran"
    return f"instructions run {total}: " + ", ".join(f"{name} {n}" for name, n in ranked)

# Run the program plain, then faster: the instructions each takes, and the answers.
def compare(text):
    global faster, place
    runs = []
    for on in (False, True):
        faster, place = on, ""
        said = []
        ran = 0
        def count(name, arg, stack):
            nonlocal ran
            ran += 1

        try:
            execute(compile(text), said, count)
        finally:
            faster = True
        runs.append((ran, ", ".join(said) or "nothing printed"))
    (plain, plain_answer), (fast, fast_answer) = runs
    if not plain and not fast:
        return "nothing ran"
    fewer = f", {plain - fast} fewer" if plain > fast else ""
    same = "the same answer" if plain_answer == fast_answer else f"not the same answer: {plain_answer}"
    return f"instructions run plain {plain}, faster {fast}{fewer}; {same}: {fast_answer}"

COMMANDS = {  # the commands, each given the rest of the line
    "asm": lambda text, said: execute(assemble(text), said),
    "run": lambda text, said: execute(compile(text), said),
    "bytes": lambda text, said: hexes(compile(text)),
    "dis": lambda text, said: dis(compile(text)),
    "trace": lambda text, said: trace(compile(text), said),
    "stats": lambda text, said: stats(compile(text)),
    "compare": lambda text, said: compare(text),
}

# Answer one line typed at the prompt, with one line.
def answer(line):
    global place
    place = ""
    command = line.split(" ")[0]
    said = []  # what the program printed, or its trace
    try:
        if command == "help":
            return "commands: " + ", ".join([*COMMANDS, "help", "exit"])
        if command not in COMMANDS:
            raise VmError(f"unknown command {command}, type help")
        return COMMANDS[command](line[len(command) :], said) or ", ".join(said) or "nothing printed"
    except VmError as error:
        return ", ".join([*said, f"error: {error}" + (f" ({place})" if place else "")])  # with where the machine was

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
