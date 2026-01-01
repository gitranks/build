// my-client: an MCP client, written from nothing, with no library. It starts an MCP server as a child program
// and talks to it in JSON-RPC, one message a line. Start it with node client.ts, then type help.
import { type ChildProcess, spawn } from "node:child_process";
import { createInterface } from "node:readline";

// The commands the client knows, as help shows them.
const HELP = [
  "connect <command>        start an MCP server: connect node .gitranks/server.mjs",
  "tools                    list the server's tools",
  'call <tool> [json]       call a tool: call add {"a": 2, "b": 3}',
  "resources                list the server's resources",
  "read <uri>               read a resource: read notes://todo",
  "prompts                  list the server's prompts",
  'prompt <name> [json]     get a prompt: prompt review {"code": "x = 1"}',
  "request <method> [json]  send any request: request ping",
  "timeout <seconds>        how long to wait for an answer: 10 at first",
  "disconnect               stop the server",
  "help                     this list",
  "exit                     stop the client",
];
// The versions of MCP this client speaks, newest first.
const VERSIONS = ["2025-11-25", "2025-06-18"];
// What each list holds, by the command that lists it.
const LISTS: Record<string, string> = { tools: "tool", resources: "resource", prompts: "prompt" };
let server: ChildProcess | undefined;
let inbox: (string | null)[] = []; // the server's lines not read yet, and null once it stopped
let wake = () => {};
let stopped = "";
let nextId = 1;
let offers: Record<string, unknown> = {};
let limit = 10000;

// What a server sends is someone else's text: control characters show as escapes, and long lines are cut.
function say(text: string, log = false): void {
  let line = text.replace(/[\u0000-\u001f\u007f]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);
  const chars = Array.from(line); // one for each character, an emoji too
  if (chars.length > 200) line = `${chars.slice(0, 200).join("")}... (${chars.length - 200} more characters)`;
  if (log) console.error(line);
  else console.log(line);
}

function firstWord(text: string): [string, string] {
  const [, word = "", rest = ""] = /^(\S*)\s*([\s\S]*)$/.exec(text.trim()) ?? [];
  return [word, rest];
}

function args(json: string): object {
  let value: unknown;
  try {
    value = JSON.parse(json || "{}");
  } catch {}
  if (typeof value === "object" && value !== null && !Array.isArray(value)) return value;
  throw new Error('the arguments must be a JSON object, such as {"a": 2}');
}

// The next line the server wrote, null once it stopped, or undefined at the deadline.
async function nextLine(deadline: number): Promise<string | null | undefined> {
  while (!inbox.length) {
    if (Date.now() >= deadline) return undefined;
    await new Promise<void>((done) => {
      const timer = setTimeout(done, deadline - Date.now());
      wake = () => {
        clearTimeout(timer);
        done();
      };
    });
  }
  return inbox.shift();
}

function send(message: object): void {
  server?.stdin?.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
}

// Send a request, then read the server's lines until the answer with the same id.
async function request(method: string, params: object = {}): Promise<any> {
  if (!server && !inbox.length) throw new Error(stopped || "connect to a server first");
  const id = nextId++;
  send({ id, method, params });
  const deadline = Date.now() + limit;
  while (true) {
    const line = await nextLine(deadline);
    if (line === undefined) {
      // Tell the server to stop the work. initialize is the one request never cancelled: the server is let go instead.
      if (method !== "initialize") send({ method: "notifications/cancelled", params: { requestId: id, reason: "timed out" } });
      throw new Error(`no answer to ${method} in ${limit / 1000}s, so the client gave up`);
    }
    if (line === null) throw new Error(stopped || "connect to a server first");
    let msg: any;
    try {
      msg = JSON.parse(line);
    } catch {
      say(`the server wrote a line that is not JSON: ${line}`);
      continue;
    }
    if (msg?.id === id && msg.method === undefined) {
      if (msg.error) throw new Error(`error ${msg.error.code}: ${msg.error.message}`);
      return msg.result ?? {};
    }
    if (msg?.method !== undefined) heard(msg);
  }
}

// A message the server sent on its own while we waited: a notification, or a request to answer.
function heard(msg: any): void {
  if ("id" in msg) {
    const error = { code: -32601, message: `Method not found: ${msg.method}` };
    return send({ id: msg.id, ...(msg.method === "ping" ? { result: {} } : { error }) });
  }
  const { level, logger, data } = msg.params ?? {};
  if (msg.method === "notifications/message") {
    say(`log ${level}${logger ? ` from ${logger}` : ""}: ${typeof data === "string" ? data : JSON.stringify(data)}`);
  } else if (String(msg.method).endsWith("/list_changed")) {
    say(`the server's ${String(msg.method).split("/")[1]} changed: list them again to see`);
  } else say(`the server sent ${msg.method}`);
}

async function connect(command: string): Promise<void> {
  const words = [...command.matchAll(/"([^"]*)"|(\S+)/g)].map((m) => m[1] ?? m[2]);
  if (!words.length) return say("connect needs a command: connect node .gitranks/server.mjs");
  await disconnect();
  // node is the Node that runs this client, so the same command works on every system.
  const program = words[0] === "node" ? process.execPath : words[0];
  const child = spawn(program, words.slice(1));
  child.stdin.on("error", () => {}); // a server that stopped can not read: its end says why
  try {
    await new Promise((started, failed) => child.once("spawn", started).once("error", failed));
  } catch (error: any) {
    return say(`could not start ${words[0]}: ${error.code === "ENOENT" ? "no such program" : error.message}`);
  }
  server = child;
  stopped = "";
  const mine: (string | null)[] = (inbox = []);
  createInterface({ input: child.stdout }).on("line", (line) => {
    if (line.trim()) mine.push(line);
    wake();
  });
  createInterface({ input: child.stderr }).on("line", (line) => say(`server log: ${line}`, true));
  child.on("close", (code) => {
    if (server === child) [server, stopped] = [undefined, `the server stopped with code ${code}`];
    mine.push(null);
    wake();
  });
  offers = {};
  const clientInfo = { name: "my-client", version: "1.0.0" };
  const asked = { protocolVersion: VERSIONS[0], capabilities: {}, clientInfo };
  const hello = await request("initialize", asked).catch((error: Error) => ({ failed: error.message }));
  if (hello.failed || !VERSIONS.includes(hello.protocolVersion)) {
    say(hello.failed ?? `the server speaks MCP ${hello.protocolVersion}, which this client does not`);
    return disconnect();
  }
  send({ method: "notifications/initialized" });
  offers = hello.capabilities ?? {};
  say(`connected to ${hello.serverInfo?.name ?? "?"} ${hello.serverInfo?.version ?? "?"}, MCP ${hello.protocolVersion}`);
  say(`it offers: ${Object.keys(offers).join(", ") || "nothing"}`);
}

// Close the server's input and wait for it to stop. One that does not stop in time is stopped.
async function disconnect(): Promise<void> {
  const child = server;
  if (!child) return;
  server = undefined;
  const closed = new Promise((done) => child.once("close", done));
  child.stdin?.end();
  let late = false;
  const timer = setTimeout(() => {
    late = true;
    child.kill("SIGKILL");
    // If a program it started still holds its output open, stop waiting for that a second later.
    setTimeout(() => [child.stdout, child.stderr].forEach((stream) => stream?.destroy()), 1000);
  }, limit);
  await closed;
  clearTimeout(timer);
  say(late ? `disconnected: the server did not stop in ${limit / 1000}s, so the client stopped it` : "disconnected");
}

// Every page of a list: nextCursor says where the next page starts.
async function list(what: string): Promise<any[]> {
  if (!Object.hasOwn(offers, what)) throw new Error(`this server offers no ${what}`);
  const items: any[] = [];
  let cursor: unknown;
  do {
    const page = await request(`${what}/list`, typeof cursor === "string" ? { cursor } : {});
    items.push(...(page[what] ?? []));
    cursor = page.nextCursor;
  } while (typeof cursor === "string");
  return items;
}

// A piece of content: text is printed line by line, and anything else is named.
function show(block: any): void {
  if (typeof block?.text === "string") for (const line of block.text.split(/\r?\n/)) say(line);
  else if (block?.data ?? block?.blob) {
    const bytes = Buffer.from(String(block.data ?? block.blob), "base64").length;
    say(`[${block.type ?? "blob"} ${block.mimeType ?? "?"}, ${bytes} bytes]`);
  } else say(`[${block?.type} ${block?.uri ?? ""}]`);
}

async function run(word: string, rest: string): Promise<void> {
  const [name, json] = firstWord(rest);
  if (word === "help") HELP.forEach((line) => say(line));
  else if (word === "connect") await connect(rest);
  else if (word === "disconnect") await (server ? disconnect() : say("not connected"));
  else if (word === "request") say(`result: ${JSON.stringify(await request(name, args(json)))}`);
  else if (word === "timeout") {
    const ok = /^[0-9]{1,4}(\.[0-9]{1,3})?$/.test(rest) && Number(rest) > 0 && Number(rest) <= 3600;
    if (!ok) return say("timeout takes seconds, from 0.001 to 3600: timeout 2.5");
    limit = Math.round(Number(rest) * 1000);
    say(`timeout: ${limit / 1000}s`);
  }
  else if (Object.hasOwn(LISTS, word)) {
    const items = await list(word);
    for (const item of items) {
      const names = Object.keys(item.inputSchema?.properties ?? {});
      for (const arg of item.arguments ?? []) names.push(`${arg.name}${arg.required ? "*" : ""}`);
      say(item.uri ? `${item.uri} (${item.mimeType ?? "?"})` : `${item.name}(${names.join(", ")}): ${item.description ?? ""}`);
    }
    say(items.length === 1 ? `1 ${LISTS[word]}` : `${items.length || "no"} ${LISTS[word]}s`);
  }
  else if (word === "call") {
    if (!name) return say('call needs a tool: call add {"a": 2, "b": 3}');
    const result = await request("tools/call", { name, arguments: args(json) });
    if (result.isError) say("the tool failed:");
    (result.content ?? []).forEach(show);
  }
  else if (word === "read") {
    if (!Object.hasOwn(offers, "resources")) return say("this server offers no resources");
    ((await request("resources/read", { uri: rest })).contents ?? []).forEach(show);
  }
  else if (word === "prompt") {
    if (!Object.hasOwn(offers, "prompts")) return say("this server offers no prompts");
    for (const message of (await request("prompts/get", { name, arguments: args(json) })).messages ?? []) {
      say(`${message.role}:`);
      show(message.content);
    }
  }
  else say(`unknown command: ${word}. Type help for the list.`);
}

// Read your commands one at a time. The prompt shows only when you type at a terminal.
say("my-client: ready. Type help for the commands.");
const lines = createInterface({ input: process.stdin })[Symbol.asyncIterator]();
while (true) {
  if (process.stdin.isTTY) process.stdout.write("client> ");
  const line = await lines.next();
  if (line.done) break;
  const [word, rest] = firstWord(line.value.trim());
  if (word === "exit") break;
  if (word) await run(word, rest).catch((error: Error) => say(error.message));
}
await disconnect();
process.exit(0);
