// vm: a bytecode machine, and a compiler from a small language to its bytecode, written from nothing.
// You type run 1 + 2 * 3 and it answers 7. Start it with: node vm.ts
import { createInterface } from "node:readline";

// A mistake in what was typed or in the program: vm says it and goes on.
class VmError extends Error {}

// Each instruction's fixed number, its opcode. An opcode from WIDE up has an operand.
const CODES: Record<string, number> = {
  add: 1, print: 5, push: 100,
};
const WIDE = 100;

// A program for the machine.
class Program {
  list: [string, string][] = []; // instructions, each a name and what follows it
}

// The assembler: text such as push 2; push 3; add, one instruction a line. At the prompt ; ends a line.
function assemble(text: string): Program {
  const p = new Program();
  for (const line of text.split(";")) {
    const [op, ...rest] = line.replace(/^[ \t]+|[ \t]+$/g, "").split(/[ \t]+/);
    if (!op) continue;
    if (!Object.hasOwn(CODES, op)) throw new VmError(`no instruction ${op}`);
    p.list.push([op, rest.join(" ")]);
  }
  return p;
}

const COMMANDS: Record<string, (text: string, said: string[]) => string | void> = { // each given the rest of the line
  asm: (text) => assemble(text).list.map(([op, rest]) => (rest ? `${op} ${rest}` : op)).join(", ") || "no instructions",
};

// Answer one line typed at the prompt, with one line.
function answer(line: string): string {
  const command = line.split(" ")[0];
  const said: string[] = []; // what the program printed, or its trace
  try {
    if (command === "help") return `commands: ${[...Object.keys(COMMANDS), "help", "exit"].join(", ")}`;
    if (!Object.hasOwn(COMMANDS, command)) throw new VmError(`unknown command ${command}, type help`);
    return COMMANDS[command](line.slice(command.length), said) || said.join(", ") || "nothing printed";
  } catch (error) {
    if (!(error instanceof VmError)) throw error;
    return [...said, `error: ${error.message}`].join(", ");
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
