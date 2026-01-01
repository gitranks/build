// vm: a bytecode machine, and a compiler from a small language to its bytecode, written from nothing.
// You type run 1 + 2 * 3 and it answers 7. Start it with: node vm.ts
import { createInterface } from "node:readline";

// A mistake in what was typed or in the program: vm says it and goes on.
class VmError extends Error {}

// Each instruction's fixed number, its opcode. An opcode from WIDE up has an operand.
const CODES: Record<string, number> = {
  add: 1, print: 5, push: 100,
  sub: 2,
  mul: 3, div: 4,
  load: 101, store: 102,
  lt: 7, le: 8, gt: 9, ge: 10, eq: 11, ne: 12,
  jump: 103, jump_if_false: 104,
  ret: 13, call: 105,
  pop: 6,
  add_const: 106,
  tail_call: 107,
};
const WIDE = 100;
const NAMES: Record<number, string> = {}; // each opcode back to its name
for (const name in CODES) NAMES[CODES[name]] = name;
const SYMBOLS: Record<string, string> = { // each operator and its instruction
  "+": "add", "-": "sub",
  "*": "mul", "/": "div",
  "<": "lt", "<=": "le", ">": "gt", ">=": "ge", "==": "eq", "!=": "ne",
};
const LIMIT = 2 ** 53 - 1; // the largest whole number a JavaScript number holds exactly
const MOST = 100000; // instructions a run may take: an endless loop stops
const DEEPEST = 100; // the calls one run may have inside each other
type Frame = { ret: number; locals: Record<number, number> }; // a call's return address and its own slots

// A program for the machine.
class Program {
  code: number[] = []; // its bytecode: numbers from 0 to 255
  constants: number[] = []; // the numbers push puts on the stack
  places = new Map<number, number>(); // each number's place in constants
  last = 0; // the offset of the last instruction written
}
let faster = true; // the compiler shortens the bytecode; compare turns it off once
let place = ""; // where the machine is, for an error: the offset and the instruction

// A whole number, from its digits.
function number(text: string): number {
  if (!/^-?[0-9]{1,15}$/.test(text)) throw new VmError(`${text} is not a whole number of 15 digits at most`);
  return Number(text);
}

// A whole number that both languages hold exactly.
function checked(n: number): number {
  if (Math.abs(n) > LIMIT) throw new VmError("number too big");
  return n;
}

// The number's place in the constant pool, where each number is once.
function constant(p: Program, value: number): number {
  if (!p.places.has(value)) p.places.set(value, p.constants.push(value) - 1);
  return p.places.get(value) as number;
}

// Add one instruction to the program.
function emit(p: Program, op: string, arg = 0): void {
  p.last = p.code.length;
  p.code.push(CODES[op]);
  if (CODES[op] >= WIDE) p.code.push(...two(arg));
}

// An operand as two bytes, high byte first: 300 is 1 and 44 (1 * 256 + 44).
function two(n: number): number[] {
  if (n < 0 || n > 65535) throw new VmError(`${n} does not fit in two bytes`);
  return [n >> 8, n & 255];
}

// Back-patching: the jump at offset at goes to here, now that here is known.
function patch(p: Program, at: number): void {
  p.code.splice(at + 1, 2, ...two(p.code.length));
}

// The assembler: text such as push 2; push 3; add, one instruction a line. At the prompt ; ends a line.
function assemble(text: string): Program {
  const p = new Program();
  for (const line of text.split(";")) {
    const [op, ...rest] = line.replace(/^[ \t]+|[ \t]+$/g, "").split(/[ \t]+/);
    if (!op) continue;
    if (!Object.hasOwn(CODES, op)) throw new VmError(`no instruction ${op}`);
    const wide = CODES[op] >= WIDE;
    if (rest.length !== (wide ? 1 : 0)) throw new VmError(`${op} takes ${wide ? "one number" : "nothing"} after it`);
    emit(p, op, op === "push" ? constant(p, number(rest[0])) : wide ? number(rest[0]) : 0);
  }
  return p;
}

// The compiler writes bytecode as it reads the program: one pass, no tree.
function compile(source: string): Program {
  const p = new Program();
  // Tokens: a number, a name, <= and the like, or any other character.
  const tokens = source.match(/[0-9]+|[A-Za-z_][A-Za-z_0-9]*|[=!<>]=|[^ \t]/gu) ?? [];
  tokens.push("the end");
  let i = 0;
  const peek = (): string => tokens[i];
  const take = (): string => tokens[i++];
  const accept = (token: string): boolean => peek() === token && take() === token;
  function expect(token: string): void {
    if (!accept(token)) throw new VmError(`expected ${token} but found ${peek()}`);
  }
  let depth = 0;
  function nested(inner: () => void): void {
    if (++depth > 40) throw new VmError("too deeply nested");
    inner();
    depth--;
  }
  const isName = (token: string): boolean => /^[A-Za-z_][A-Za-z_0-9]*$/.test(token);
  let names = new Map<string, number>(); // the variables being compiled, each with its slot
  const fns = new Map<string, [number, number]>(); // each function's offset and how many parameters
  let inside = false; // the compiler is inside a function
  // A jump to a place not known yet: patch fills it in later.
  function jumpAhead(op: string): number {
    const at = p.code.length;
    emit(p, op, 0);
    return at;
  }
  function block(): void {
    expect("{");
    nested(() => statements("}"));
  }
  // Statements, up to the end or a block's }. A ; between two is allowed, not needed.
  function statements(end: string): void {
    while (!accept(end)) {
      if (peek() === "the end") throw new VmError(`expected ${end} but found the end`);
      if (!accept(";")) statement();
    }
  }
  function statement(): void {
    if (accept("if")) {
      expression();
      const skip = jumpAhead("jump_if_false");
      block();
      if (!accept("else")) return patch(p, skip);
      const end = jumpAhead("jump");
      patch(p, skip);
      block();
      return patch(p, end);
    }
    if (accept("while")) {
      const top = p.code.length;
      expression();
      const done = jumpAhead("jump_if_false");
      block();
      emit(p, "jump", top);
      return patch(p, done);
    }
    if (accept("fn")) {
      const over = jumpAhead("jump"); // the function runs only when called: jump over it
      const name = take();
      if (!isName(name)) throw new VmError(`expected a name but found ${name}`);
      const outer: [Map<string, number>, boolean] = [names, inside]; // a function inside a function works too
      [names, inside] = [new Map(), true];
      expect("(");
      while (!accept(")")) {
        if (names.size) expect(",");
        const param = take();
        if (!isName(param) || names.has(param)) throw new VmError(`expected a new name but found ${param}`);
        names.set(param, names.size);
      }
      fns.set(name, [p.code.length, names.size]);
      // the arguments, last on top, off the stack into their slots
      for (let slot = names.size - 1; slot >= 0; slot--) emit(p, "store", slot);
      block();
      emit(p, "push", constant(p, 0)); // a function that ends with no return gives 0
      emit(p, "ret");
      [names, inside] = outer;
      return patch(p, over);
    }
    if (accept("return")) {
      if (!inside) throw new VmError("return is only for inside a function");
      expression();
      // A tail call: the last thing the function does, so it can take over this frame.
      if (faster && p.code[p.last] === CODES.call) p.code[p.last] = CODES.tail_call;
      return emit(p, "ret");
    }
    if (isName(peek()) && tokens[i + 1] === "=") {
      const name = take();
      take();
      expression();
      if (!names.has(name)) names.set(name, names.size); // a new variable takes the next slot
      return emit(p, "store", names.get(name) as number);
    }
    expression();
    emit(p, inside ? "pop" : "print"); // a value alone is printed; in a function, dropped
  }
  // An operand, then each operator of ops and the operand after it, left to right.
  function binary(ops: string[], operand: () => void): void {
    const start = p.code.length;
    operand();
    while (ops.includes(peek())) {
      const op = SYMBOLS[take()];
      const mid = p.code.length;
      operand();
      if (fold(start, mid, op)) continue;
      // push k, add becomes add_const k: one dispatch, not two.
      if (faster && op === "add" && p.code.length - mid === 3 && p.code[mid] === CODES.push) p.code[mid] = CODES.add_const;
      else emit(p, op);
    }
  }
  // Constant folding: two known numbers are worked out once, at compile time.
  function fold(start: number, mid: number, op: string): boolean {
    const end = p.code.length;
    if (!faster || mid - start !== 3 || end - mid !== 3) return false;
    if (p.code[start] !== CODES.push || p.code[mid] !== CODES.push) return false;
    let value: number;
    try {
      value = operate(op, p.constants[decode(p.code, start)[1]], p.constants[decode(p.code, mid)[1]]);
    } catch {
      return false; // such as 1 / 0: left for the machine to say
    }
    p.code.length = start;
    emit(p, "push", constant(p, value));
    return true;
  }
  const expression = (): void => binary(["<", "<=", ">", ">=", "==", "!="], sum);
  const sum = (): void => binary(["+", "-"], product);
  const product = (): void => binary(["*", "/"], primary);
  function primary(): void {
    const token = take();
    if (/^[0-9]/.test(token)) emit(p, "push", constant(p, number(token)));
    else if (token === "(") {
      nested(expression);
      expect(")");
    }
    else if (fns.has(token) && accept("(")) {
      const [at, params] = fns.get(token) as [number, number];
      let count = 0;
      for (; !accept(")"); count++) {
        if (count) expect(",");
        nested(expression);
      }
      if (count !== params) throw new VmError(`wrong number of arguments for ${token}`);
      emit(p, "call", at);
    }
    else if (names.has(token)) emit(p, "load", names.get(token) as number);
    else if (isName(token)) throw new VmError(`${token} is not defined`);
    else throw new VmError(`expected a value but found ${token}`);
  }
  statements("the end");
  if (faster) shortenJumps(p);
  return p;
}

// A jump to a jump goes straight to where that one goes.
function shortenJumps(p: Program): void {
  for (let pc = 0; pc < p.code.length; ) {
    const [name, arg, next] = decode(p.code, pc);
    if (name === "jump" || name === "jump_if_false") {
      let to = arg;
      for (let hops = 0; hops < 10 && p.code[to] === CODES.jump; hops++) to = decode(p.code, to)[1];
      p.code.splice(pc + 1, 2, ...two(to));
    }
    pc = next;
  }
}

// One operator on two numbers: a was under b on the stack.
function operate(name: string, a: number, b: number): number {
  if (name === "add") return checked(a + b);
  if (name === "sub") return checked(a - b);
  if (name === "mul") return checked(a * b);
  if (name === "div") {
    if (b === 0) throw new VmError("division by zero");
    return Math.floor(a / b); // rounded down, as in Python: 7 / 2 is 3, and -7 / 2 is -4
  }
  // 1 for true and 0 for false: the machine has whole numbers only.
  if (name === "lt") return Number(a < b);
  if (name === "le") return Number(a <= b);
  if (name === "gt") return Number(a > b);
  if (name === "ge") return Number(a >= b);
  if (name === "eq") return Number(a === b);
  return Number(a !== b);
}

// The instruction at offset pc: its name, its operand, and the next offset.
function decode(code: number[], pc: number): [string, number, number] {
  const name = NAMES[code[pc]];
  if (!name) throw new VmError(`bad opcode ${code[pc]}`);
  if (CODES[name] >= WIDE && pc + 3 > code.length) throw new VmError("the operand is cut short");
  return CODES[name] < WIDE ? [name, 0, pc + 1] : [name, code[pc + 1] * 256 + code[pc + 2], pc + 3];
}

// An instruction as text, as the assembler reads it.
function show(p: Program, name: string, arg: number): string {
  if (name === "push") return `push ${p.constants[arg]}`;
  if (name === "add_const") return `add_const ${p.constants[arg]}`;
  return CODES[name] >= WIDE ? `${name} ${arg}` : name;
}

// The machine: it runs the instructions one after another, on a stack of numbers.
// watch, when given, sees each instruction and the stack after it.
type Watch = (name: string, arg: number, stack: number[]) => void;
function execute(p: Program, said: string[], watch?: Watch): void {
  const stack: number[] = [];
  const pop = (): number => {
    if (!stack.length) throw new VmError("the stack is empty");
    return stack.pop() as number;
  };
  const frames: Frame[] = [{ ret: 0, locals: {} }]; // the top level's frame
  // A constant from the pool. Bytecode by hand can point past its end.
  const pooled = (k: number): number => {
    if (k >= p.constants.length) throw new VmError(`bad operand ${k}`);
    return p.constants[k];
  };
  let ran = 0;
  let pc = 0;
  while (pc < p.code.length) {
    place = `at ${pc}`;
    const [name, arg, next] = decode(p.code, pc);
    place += ` ${name}`;
    pc = next;
    if (++ran > MOST) throw new VmError(`stopped after ${MOST} instructions`);
    const frame = frames[frames.length - 1];
    if (name === "push") stack.push(pooled(arg));
    else if (name === "print") said.push(String(pop()));
    else if (name === "load") stack.push(frame.locals[arg] ?? 0);
    else if (name === "store") frame.locals[arg] = pop();
    else if (name === "jump") pc = arg;
    else if (name === "jump_if_false") pc = pop() === 0 ? arg : pc;
    else if (name === "call") {
      if (frames.length > DEEPEST) throw new VmError(`more than ${DEEPEST} calls inside each other`);
      frames.push({ ret: pc, locals: {} }); // a new frame: the return address, its own slots
      pc = arg;
    }
    // back to the return address, and the frame is gone. At the top level, the end.
    else if (name === "ret") pc = frames.length > 1 ? (frames.pop() as Frame).ret : p.code.length;
    else if (name === "pop") pop();
    else if (name === "add_const") stack.push(operate("add", pop(), pooled(arg)));
    else if (name === "tail_call") {
      frame.locals = {}; // the same frame, new slots
      pc = arg;
    }
    else {
      const b = pop();
      stack.push(operate(name, pop(), b));
    }
    watch?.(name, arg, stack);
  }
}

// The bytecode in hexadecimal, two digits a byte.
function bytes(p: Program): string {
  const hex = p.code.map((byte) => byte.toString(16).padStart(2, "0")).join(" ") || "none";
  return `constants ${p.constants.join(" ") || "none"}, code ${hex}`;
}

// The disassembler: the bytes back as instructions, each after its offset.
function dis(p: Program): string {
  const lines: string[] = [];
  for (let pc = 0; pc < p.code.length; ) {
    const [name, arg, next] = decode(p.code, pc);
    lines.push(`${pc} ${show(p, name, arg)}`);
    pc = next;
  }
  return lines.join(", ") || "no instructions";
}

// The stack after each instruction: the first 12, then how many more.
function trace(p: Program, said: string[]): void {
  let more = 0;
  execute(p, [], (name, arg, stack) => {
    if (said.length < 12) said.push(`${show(p, name, arg)} [${stack.join(" ")}]`);
    else said[12] = `and ${++more} more`;
  });
}

// The instructions a run takes, by name, the most used first.
function stats(p: Program): string {
  const counts = new Map<string, number>();
  let total = 0;
  execute(p, [], (name) => {
    counts.set(name, (counts.get(name) ?? 0) + 1);
    total++;
  });
  const list = [...counts].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  return total ? `instructions run ${total}: ${list.map(([name, n]) => `${name} ${n}`).join(", ")}` : "nothing ran";
}

// Run the program plain, then faster: the instructions each takes, and the answers.
function compare(text: string): string {
  const runs = [false, true].map((on) => {
    [faster, place] = [on, ""];
    const said: string[] = [];
    let ran = 0;
    try {
      execute(compile(text), said, () => ran++);
    } finally {
      faster = true;
    }
    return { ran, answer: said.join(", ") || "nothing printed" };
  });
  const [plain, fast] = runs;
  if (!plain.ran && !fast.ran) return "nothing ran";
  const fewer = plain.ran > fast.ran ? `, ${plain.ran - fast.ran} fewer` : "";
  const same = plain.answer === fast.answer ? "the same answer" : `not the same answer: ${plain.answer}`;
  return `instructions run plain ${plain.ran}, faster ${fast.ran}${fewer}; ${same}: ${fast.answer}`;
}

const COMMANDS: Record<string, (text: string, said: string[]) => string | void> = { // each given the rest of the line
  asm: (text, said) => execute(assemble(text), said),
  run: (text, said) => execute(compile(text), said),
  bytes: (text) => bytes(compile(text)),
  dis: (text) => dis(compile(text)),
  trace: (text, said) => trace(compile(text), said),
  stats: (text) => stats(compile(text)),
  compare: (text) => compare(text),
};

// Answer one line typed at the prompt, with one line.
function answer(line: string): string {
  const command = line.split(" ")[0];
  const said: string[] = []; // what the program printed, or its trace
  place = "";
  try {
    if (command === "help") return `commands: ${[...Object.keys(COMMANDS), "help", "exit"].join(", ")}`;
    if (!Object.hasOwn(COMMANDS, command)) throw new VmError(`unknown command ${command}, type help`);
    return COMMANDS[command](line.slice(command.length), said) || said.join(", ") || "nothing printed";
  } catch (error) {
    if (!(error instanceof VmError)) throw error;
    return [...said, `error: ${error.message}${place ? ` (${place})` : ""}`].join(", "); // with where the machine was
  }
}

console.log("vm: ready. Type help for the commands.");
const ask = () => process.stdin.isTTY && process.stdout.write("vm> "); // the prompt, only at a terminal
ask();
createInterface({ input: process.stdin }).on("line", (line) => {
  const text = line.replace(/^[ \t]+|[ \t]+$/g, "");
  if (text === "exit") process.exit(0);
  if (text) console.log(answer(text));
  ask();
});
