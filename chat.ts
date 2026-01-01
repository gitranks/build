// chat: a chat client for a model, written from nothing. Start it: node chat.ts
import { createInterface } from "node:readline";

// The model server and the model: Ollama here, unless --url and --model say another.
function option(name: string, fallback: string): string {
  const at = process.argv.indexOf(name);
  return at > 0 && process.argv[at + 1] ? process.argv[at + 1] : fallback;
}
const SERVER = option("--url", "http://127.0.0.1:11434/v1");
const MODEL = option("--model", "qwen2.5:3b");

const HELP = [
  "/help            this list",
  "/reset           forget the conversation",
  "/system [text]   show or change the system prompt",
  "/exit            stop the chat",
].join("\n");

type Message = { role: string; content: string }; // who said it, and what
// The conversation, sent whole with each new message. First the system prompt: what the model reads first.
let messages: Message[] = [{ role: "system", content: "You are a helpful assistant. Answer in a few short sentences." }];

// Send a request to the model server, and give back its response.
async function post(body: object): Promise<Response> {
  const headers = { "Content-Type": "application/json" };
  return await fetch(`${SERVER}/chat/completions`, { method: "POST", headers, body: JSON.stringify(body) });
}

// Send messages to the model, and give back its answer.
async function ask(sent: Message[]): Promise<string> {
  const response = await post({ model: MODEL, messages: sent });
  const answer = await response.json();
  return answer.choices[0].message.content;
}

async function turn(text: string): Promise<void> {
  messages.push({ role: "user", content: text });
  const answer = await ask(messages);
  messages.push({ role: "assistant", content: answer });
  console.log(answer);
}

const lines = createInterface({ input: process.stdin })[Symbol.asyncIterator]();
async function line(): Promise<string | undefined> {
  process.stdout.write("you> ");
  return (await lines.next()).value;
}

console.log(`chat: ready, model ${MODEL}. Type a message, or /help for the commands.`);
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
  else if (command.startsWith("/")) console.log(`chat: there is no command ${command}. Type /help for the list.`);
  else if (text) await turn(text);
}
process.exit(0);
