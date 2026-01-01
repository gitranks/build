// minish: a small command shell, written from nothing, with no library.
// You type a command, such as echo hello, and it runs it. Start it with: node minish.ts
import { createInterface } from "node:readline";

let status = 0; // the exit code of the last command
type Write = (text: string) => void;

// Write a message on the error stream and give back the exit code that goes with it.
function fail(message: string, code: number, err: Write = (text) => process.stderr.write(text)) {
  err(`minish: ${message}\n`);
  return code;
}

// The commands minish runs itself. They write through out and err: the screen, for now.
const BUILTINS: Record<string, (args: string[], out: Write, err: Write) => number> = {
  echo: (args, out) => {
    out(args.join(" ") + "\n");
    return 0;
  },
  exit: () => process.exit(status),
};

// Split the line into words and run the command the first word names.
async function runLine(line: string) {
  const [name, ...args] = line.split(/[ \t]+/).filter((word) => word);
  if (name === undefined) return;
  if (Object.hasOwn(BUILTINS, name)) status = BUILTINS[name](args, (text) => process.stdout.write(text), (text) => process.stderr.write(text));
  else status = fail(`${name}: command not found`, 127);
}

// Read a line, run it, and again. The prompt $ shows only when a person types at a terminal.
const lines = createInterface({ input: process.stdin });
const prompt = () => process.stdin.isTTY && process.stdout.write("$ ");
prompt();
for await (const line of lines) {
  await runLine(line);
  prompt();
}
process.exit(status);
