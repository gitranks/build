// minish: a small command shell, written from nothing, with no library.
// You type a command, such as echo hello, and it runs it. Start it with: node minish.ts
import { createInterface } from "node:readline";

let status = 0; // the exit code of the last command

// Split the line into words and run the command the first word names. minish knows no command but exit yet.
async function runLine(line: string) {
  const [name] = line.split(/[ \t]+/).filter((word) => word);
  if (name === undefined) return;
  if (name === "exit") process.exit(status);
  process.stderr.write(`minish: ${name}: command not found\n`);
  status = 127;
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
