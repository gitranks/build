// vm: a bytecode machine, and a compiler from a small language to its bytecode, written from nothing.
// You type run 1 + 2 * 3 and it answers 7. Start it with: node vm.ts
import { createInterface } from "node:readline";

// A mistake in what was typed or in the program: vm says it and goes on.
class VmError extends Error {}

const COMMANDS: Record<string, (text: string, said: string[]) => string | void> = { // each given the rest of the line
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
