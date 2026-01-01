// chat: a chat client for a model, written from nothing. Start it: node chat.ts
import { createInterface } from "node:readline";

// The model server and the model: Ollama here, unless --url and --model say another.
function option(name: string, fallback: string): string {
  const at = process.argv.indexOf(name);
  return at > 0 && process.argv[at + 1] ? process.argv[at + 1] : fallback;
}
const SERVER = option("--url", "http://127.0.0.1:11434/v1");
let model = option("--model", "qwen2.5:3b");
// A key for a server that wants one, from the environment. Never printed.
const KEY = process.env.CHAT_API_KEY ?? "";

const HELP = [
  "/help            this list",
  "/reset           forget the conversation",
  "/system [text]   show or change the system prompt",
  "/model [name]    show or change the model",
  "/exit            stop the chat",
].join("\n");

type Message = { role: string; content: string }; // who said it, and what
// The conversation, sent whole with each new message. First the system prompt: what the model reads first.
let messages: Message[] = [{ role: "system", content: "You are a helpful assistant. Answer in a few short sentences." }];

// Send a request to the model server, and give back its response.
async function post(body: object): Promise<Response> {
  const headers = { "Content-Type": "application/json", ...(KEY ? { Authorization: `Bearer ${KEY}` } : {}) };
  const response = await fetch(`${SERVER}/chat/completions`, { method: "POST", headers, body: JSON.stringify(body) });
  if (!response.ok) throw new Error(await problem(response));
  return response;
}

// What the server said: its JSON error's message, or its text's first line.
async function problem(response: Response): Promise<string> {
  const body = await response.text();
  let why = body.trim().split("\n")[0].slice(0, 100);
  try {
    const error = JSON.parse(body).error;
    why = typeof error === "string" ? error : error.message;
  } catch {}
  return `the server answered ${response.status}: ${why || "no reason given"}`;
}

function failed(error: Error): string {
  if (error.message === "fetch failed") return `no answer from the server at ${SERVER}. Is it running? README.md says how to start it.`;
  return error.message;
}

// Send messages to the model, and give back its answer.
async function ask(sent: Message[]): Promise<string> {
  const response = await post({ model, messages: sent });
  const answer = await response.json();
  return answer.choices[0].message.content;
}

async function turn(text: string): Promise<void> {
  messages.push({ role: "user", content: text });
  try {
    messages.push({ role: "assistant", content: await ask(messages) });
    console.log(messages.at(-1)?.content);
  } catch (error) {
    messages.pop(); // no answer, so your message leaves the conversation
    console.log(`chat: ${failed(error as Error)}`);
  }
}

const lines = createInterface({ input: process.stdin })[Symbol.asyncIterator]();
async function line(): Promise<string | undefined> {
  process.stdout.write("you> ");
  return (await lines.next()).value;
}

const key = KEY ? "a key from CHAT_API_KEY" : "no key";
console.log(`chat: ready, model ${model}, ${key}. Type a message, or /help for the commands.`);
for (let said = await line(); said !== undefined; said = await line()) {
  const text = said.trim();
  const command = text.split(" ")[0];
  const rest = text.slice(command.length).trim();
  if (command === "/exit") break;
  else if (command === "/help") console.log(HELP);
  else if (command === "/reset") {
    messages = [messages[0]];
    console.log("chat: the conversation is forgotten.");
  }
  else if (command === "/system") {
    if (rest) messages[0].content = rest;
    console.log(`chat: the system prompt is${rest ? " now" : ""}: ${messages[0].content}`);
  }
  else if (command === "/model") {
    if (rest) model = rest;
    console.log(`chat: the model is${rest ? " now" : ""} ${model}.`);
  }
  else if (command.startsWith("/")) console.log(`chat: there is no command ${command}. Type /help for the list.`);
  else if (text) await turn(text);
}
process.exit(0);
