// chat: a chat client for a model, written from nothing. Start it: node chat.ts
import { createInterface } from "node:readline";

const HELP = [
  "/help            this list",
  "/exit            stop the chat",
].join("\n");

const lines = createInterface({ input: process.stdin })[Symbol.asyncIterator]();
async function line(): Promise<string | undefined> {
  process.stdout.write("you> ");
  return (await lines.next()).value;
}

console.log("chat: ready. Type a message, or /help for the commands.");
for (let said = await line(); said !== undefined; said = await line()) {
  const text = said.trim();
  const command = text.split(" ")[0];
  if (command === "/exit") break;
  else if (command === "/help") console.log(HELP);
  else if (command.startsWith("/")) console.log(`chat: there is no command ${command}. Type /help for the list.`);
  else if (text) console.log(`chat: no model yet, so nothing answers this: ${text}`);
}
process.exit(0);
