// minish: a small command shell, written from nothing, with no library.
// You type a command, such as echo hello, and it runs it. Start it with: node minish.ts
import { spawn } from "node:child_process";
import * as fs from "node:fs";
import { homedir } from "node:os";
import { createInterface } from "node:readline";
import type { Readable } from "node:stream";

// The shell's variables. Each one goes to the programs it starts. $NODE is the runtime that runs minish.
const vars: Record<string, string | undefined> = { ...process.env, NODE: process.execPath };

let status = 0; // the exit code of the last command: $?

// A command as read from the line: its words, and the files its streams go to.
type Command = { words: string[]; input?: string; output?: string; append?: boolean; errors?: string };
type Write = (text: string) => void;

// Write a message on the error stream and give back the exit code that goes with it.
function fail(message: string, code: number, err: Write = (text) => process.stderr.write(text)) {
  err(`minish: ${message}\n`);
  return code;
}

const OPS = ["&&", "||", ">>", "2>", ";", "|", ">", "<"];

// Read one pipeline from the line, from position i, up to ; && || or the end.
// Variables are read now, so $? is the code of the command just before.
function read(line: string, i: number) {
  const pipeline: Command[] = [{ words: [] }];
  let word = "", has = false, quote = "";
  let target = ""; // the sign the next word is the file of
  let pattern = "", wild = false; // the word as a pattern, and whether it has a * or ? out of quotes
  const add = (text: string, star = false) => {
    word += text;
    pattern += star ? (text === "*" ? ".*" : ".") : text.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&");
    wild ||= star;
    has = true;
  };
  const end = () => {
    if (!has) return;
    const command = pipeline[pipeline.length - 1];
    if (!target && !command.words.length && !word) throw new Error("a command's name can not be empty");
    const re = new RegExp(`^${pattern}$`, "s");
    const names = wild ? fs.readdirSync(".").filter((name) => !name.startsWith(".") && re.test(name)).sort() : [];
    if (target === ">" || target === ">>") Object.assign(command, { output: word, append: target === ">>" });
    else if (target === "<") command.input = word;
    else if (target === "2>") command.errors = word;
    else command.words.push(...(names.length ? names : [word]));
    word = pattern = target = "";
    has = wild = false;
  };
  for (; i < line.length; i++) {
    const c = line[i];
    const op = quote ? undefined : OPS.find((o) => line.startsWith(o, i) && (o !== "2>" || !has));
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
      if (target) throw new Error(`a file name is missing after ${target}`);
      i += op.length - 1;
      if (op === ";" || op === "&&" || op === "||") return { pipeline, op, next: i + 1 };
      if (op === "|") pipeline.push({ words: [] });
      else target = op;
    } else add(c, c === "*" || c === "?");
  }
  if (quote) throw new Error("a quote is not closed");
  end();
  if (target) throw new Error(`a file name is missing after ${target}`);
  return { pipeline, op: "", next: line.length };
}

// The commands minish runs itself. They write through out and err, so > and | work for them too.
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
// It reads incoming, the pipe before it, or else the keyboard; and writes on the screen if last, or else into a pipe.
function start(command: Command, incoming: Readable | string | undefined, last: boolean) {
  const [name, ...args] = command.words;
  const files: { in?: number; out?: number; err?: number } = {};
  try {
    if (command.input !== undefined) files.in = fs.openSync(command.input, "r");
    if (command.output !== undefined) files.out = fs.openSync(command.output, command.append ? "a" : "w");
    if (command.errors !== undefined) files.err = fs.openSync(command.errors, "w");
  } catch (error) {
    for (const fd of Object.values(files)) fs.closeSync(fd);
    if (typeof incoming === "object") incoming.destroy(); // nobody reads it now: close it, so the writer stops
    // The files open in this order, so the first one not open yet is the one that failed.
    const failed = [command.input, command.output, command.errors].filter((file) => file !== undefined)[Object.keys(files).length];
    return { wait: Promise.resolve(fail(`cannot open ${failed}`, 1)), output: "" };
  }
  const to = (fd: number | undefined, other: Write): Write => (fd === undefined ? other : (text) => fs.writeSync(fd, text));
  const close = (code: number) => {
    for (const fd of Object.values(files)) fs.closeSync(fd);
    return code;
  };
  const err = to(files.err, (text) => process.stderr.write(text));
  if (Object.hasOwn(BUILTINS, name)) {
    if (typeof incoming === "object") incoming.destroy(); // a builtin reads nothing: close the pipe, so the writer stops
    let text = "";
    const code = BUILTINS[name](args, to(files.out, last ? (t) => process.stdout.write(t) : (t) => (text += t)), err);
    return { wait: Promise.resolve(close(code)), output: text };
  }
  const child = spawn(name, args, { env: vars, stdio: [files.in ?? (incoming === undefined ? "inherit" : "pipe"), files.out ?? (last ? "inherit" : "pipe"), files.err ?? "inherit"] });
  // When the reader stops, close the pipe it read from, so the writer before it stops too.
  const stop = () => typeof incoming === "object" && incoming.destroy();
  child.stdin?.on("error", stop);
  child.on("exit", stop);
  child.on("error", stop);
  if (typeof incoming === "string") child.stdin?.end(incoming);
  if (typeof incoming === "object" && child.stdin) incoming.pipe(child.stdin);
  const wait = new Promise<number>((done) => {
    child.on("error", (error: NodeJS.ErrnoException) => done(error.code === "ENOENT" ? fail(`${name}: command not found`, 127, err) : fail(`${name}: cannot run it`, 126, err)));
    child.on("close", (code) => done(code ?? 1));
  });
  return { wait: wait.then(close), output: child.stdout ?? undefined };
}

// Run the commands of a pipeline side by side, each one's output going into the next one's input as it comes.
async function run(pipeline: Command[]) {
  if (pipeline.some((command) => !command.words.length)) return pipeline.length > 1 ? fail("a command is missing", 2) : status;
  const waits: Promise<number>[] = [];
  let incoming: Readable | string | undefined;
  for (const [n, command] of pipeline.entries()) {
    const started = start(command, incoming, n === pipeline.length - 1);
    waits.push(started.wait);
    incoming = started.output;
  }
  const codes = await Promise.all(waits);
  return codes[codes.length - 1];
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
    if (!skip) status = await run(part.pipeline);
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
