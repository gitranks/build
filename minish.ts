// minish: a small command shell, written from nothing, with no library.
// You type a command, such as echo hello, and it runs it. Start it with: node minish.ts
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";

// The shell's variables. Each one goes to the programs it starts. $NODE is the runtime that runs minish.
const vars: Record<string, string | undefined> = { ...process.env, NODE: process.execPath };

let status = 0; // the exit code of the last command
type Write = (text: string) => void;

// Write a message on the error stream and give back the exit code that goes with it.
function fail(message: string, code: number, err: Write = (text) => process.stderr.write(text)) {
  err(`minish: ${message}\n`);
  return code;
}

// Read a command's words from the line. A space ends a word; quotes and \ keep what they hold as it is.
function read(line: string) {
  const words: string[] = [];
  let word = "", has = false, quote = "";
  const add = (text: string) => {
    word += text;
    has = true;
  };
  const end = () => {
    if (!has) return;
    if (!words.length && !word) throw new Error("a command's name can not be empty");
    words.push(word);
    word = "";
    has = false;
  };
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === quote) quote = "";
    else if (quote === "'") add(c);
    else if (c === "\\" && (!quote || '"\\$'.includes(line[i + 1]))) add(line[++i] ?? "\\");
    else if (c === "$") {
      const name = /^[A-Za-z_][A-Za-z0-9_]*/.exec(line.slice(i + 1))?.[0];
      const value = name ? (vars[name] ?? "") : "$";
      if (value) add(value);
      i += name?.length ?? 0;
    } else if (quote) add(c);
    else if (c === "'" || c === '"') {
      quote = c;
      has = true;
    } else if (c === " " || c === "\t") end();
    else add(c);
  }
  if (quote) throw new Error("a quote is not closed");
  end();
  return words;
}

// The commands minish runs itself. They write through out and err: the screen, for now.
const BUILTINS: Record<string, (args: string[], out: Write, err: Write) => number> = {
  echo: (args, out) => {
    out(args.join(" ") + "\n");
    return 0;
  },
  exit: () => process.exit(status),
  export: (args, out, err) => {
    for (const arg of args) {
      const [, name, value] = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/s.exec(arg) ?? [];
      if (name === undefined) return fail(`export: not NAME=value: ${arg}`, 2, err);
      vars[name] = value;
    }
    return 0;
  },
};

// Start one command: a builtin runs inside minish, any other as a program of its own. wait ends with its exit code.
function start(words: string[]) {
  const [name, ...args] = words;
  if (Object.hasOwn(BUILTINS, name)) return { wait: Promise.resolve(BUILTINS[name](args, (text) => process.stdout.write(text), (text) => process.stderr.write(text))) };
  const child = spawn(name, args, { env: vars, stdio: "inherit" });
  const wait = new Promise<number>((done) => {
    child.on("error", (error: NodeJS.ErrnoException) => done(error.code === "ENOENT" ? fail(`${name}: command not found`, 127) : fail(`${name}: cannot run it`, 126)));
    child.on("close", (code) => done(code ?? 1));
  });
  return { wait };
}

// Run one command and wait for it to end.
async function run(words: string[]) {
  if (!words.length) return status;
  return start(words).wait;
}

// Read the line's words, then run the command the first word names.
async function runLine(line: string) {
  let words;
  try {
    words = read(line);
  } catch (error) {
    status = fail((error as Error).message, 2);
    return;
  }
  status = await run(words);
}

// Read a line, run it, and again. The prompt $ shows only when a person types at a terminal.
const lines = createInterface({ input: process.stdin });
const prompt = () => process.stdin.isTTY && process.stdout.write("$ ");
prompt();
for await (const line of lines) {
  process.stdin.pause(); // a program minish starts may read what you type, so minish stops reading while it runs
  await runLine(line);
  process.stdin.resume();
  prompt();
}
process.exit(status);
