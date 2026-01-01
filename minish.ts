// minish: a small command shell, written from nothing, with no library.
// You type a command, such as echo hello, and it runs it. Start it with: node minish.ts
import { spawn } from "node:child_process";
import { homedir } from "node:os";
import { createInterface } from "node:readline";

// The shell's variables. Each one goes to the programs it starts. $NODE is the runtime that runs minish.
const vars: Record<string, string | undefined> = { ...process.env, NODE: process.execPath };

let status = 0; // the exit code of the last command: $?

// A command as read from the line: its words.
type Command = { words: string[] };
type Write = (text: string) => void;

// Write a message on the error stream and give back the exit code that goes with it.
function fail(message: string, code: number, err: Write = (text) => process.stderr.write(text)) {
  err(`minish: ${message}\n`);
  return code;
}

const OPS = ["&&", "||", ";"];

// Read one command from the line, from position i, up to ; && || or the end.
// Variables are read now, so $? is the code of the command just before.
function read(line: string, i: number) {
  const command: Command = { words: [] };
  let word = "", has = false, quote = "";
  const add = (text: string) => {
    word += text;
    has = true;
  };
  const end = () => {
    if (!has) return;
    if (!command.words.length && !word) throw new Error("a command's name can not be empty");
    command.words.push(word);
    word = "";
    has = false;
  };
  for (; i < line.length; i++) {
    const c = line[i];
    const op = quote ? undefined : OPS.find((o) => line.startsWith(o, i));
    if (c === quote) quote = "";
    else if (quote === "'") add(c);
    else if (c === "\\" && (!quote || '"\\$'.includes(line[i + 1]))) add(line[++i] ?? "\\");
    else if (c === "$") {
      const name = /^(\?|[A-Za-z_][A-Za-z0-9_]*)/.exec(line.slice(i + 1))?.[0];
      const value = name === "?" ? String(status) : name ? (vars[name] ?? "") : "$";
      if (value) add(value);
      i += name?.length ?? 0;
    } else if (quote) add(c);
    else if (c === "'" || c === '"') {
      quote = c;
      has = true;
    } else if (c === " " || c === "\t") end();
    else if (op) {
      end();
      return { command, op, next: i + op.length };
    } else add(c);
  }
  if (quote) throw new Error("a quote is not closed");
  end();
  return { command, op: "", next: line.length };
}

// The commands minish runs itself. They write through out and err: the screen, for now.
const BUILTINS: Record<string, (args: string[], out: Write, err: Write) => number> = {
  echo: (args, out) => {
    out(args.join(" ") + "\n");
    return 0;
  },
  exit: (args, out, err) => {
    if (args.length && !/^[0-9]+$/.test(args[0])) return fail(`exit: not a number: ${args[0]}`, 2, err);
    process.exit(args.length ? Number(args[0]) % 256 : status);
  },
  export: (args, out, err) => {
    for (const arg of args) {
      const [, name, value] = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/s.exec(arg) ?? [];
      if (name === undefined) return fail(`export: not NAME=value: ${arg}`, 2, err);
      vars[name] = value;
    }
    return 0;
  },
  // cd must be a builtin: a program it started would change its own folder, not minish's.
  cd: (args, out, err) => {
    try {
      process.chdir(args[0] ?? homedir());
      return 0;
    } catch {
      return fail(`cd: no such folder: ${args[0]}`, 1, err);
    }
  },
  pwd: (args, out) => {
    out(process.cwd() + "\n");
    return 0;
  },
};

// Start one command: a builtin runs inside minish, any other as a program of its own. wait ends with its exit code.
function start(command: Command) {
  const [name, ...args] = command.words;
  if (Object.hasOwn(BUILTINS, name)) return { wait: Promise.resolve(BUILTINS[name](args, (text) => process.stdout.write(text), (text) => process.stderr.write(text))) };
  const child = spawn(name, args, { env: vars, stdio: "inherit" });
  const wait = new Promise<number>((done) => {
    child.on("error", (error: NodeJS.ErrnoException) => done(error.code === "ENOENT" ? fail(`${name}: command not found`, 127) : fail(`${name}: cannot run it`, 126)));
    child.on("close", (code) => done(code ?? 1));
  });
  return { wait };
}

// Run one command and wait for it to end.
async function run(command: Command) {
  if (!command.words.length) return status;
  return start(command).wait;
}

// Run a line: each pipeline in turn. After && the next one runs only if the last code was 0, after || only if not.
async function runLine(line: string) {
  let op = ";";
  for (let i = 0; i < line.length; ) {
    let part;
    try {
      part = read(line, i);
    } catch (error) {
      status = fail((error as Error).message, 2);
      return;
    }
    const skip = (op === "&&" && status !== 0) || (op === "||" && status === 0);
    if (!skip) status = await run(part.command);
    op = part.op;
    i = part.next;
  }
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
