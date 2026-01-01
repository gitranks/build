// The quiet check of a step: it sends the chat lines made from the seed, a stand-in answers in the model's place
// from a script, and it prints what the chat said. It decides nothing: GitRanks compares the print.
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const step = process.argv[2] ?? "";
let n = 1;
for (const ch of process.argv[3] ?? "1") n = (n * 31 + ch.charCodeAt(0)) % 2147483647;
const pick = (list) => list[(n = (n * 48271) % 2147483647 || 1) % list.length];
const said = []; // each line to print, with the step it is about, or "always"
const CHAT = resolve("chat.ts");
const folder = fs.mkdtempSync(join(tmpdir(), "chat-check-")); // the chat runs here, so its files land here
const KEY = `sk-${pick(["owl", "fox", "elk"])}-${n % 100000}`; // a made-up key, never to be printed
const script = new Map(); // each message's answers, one for each time it is asked; the last one stays
const answer = (message, ...answers) => script.set(message, answers);
const notes = []; // what the stand-in saw, as [message, line]
const asked = new Map(); // how many times each message was asked
let printed = ""; // what the chat prints
const heard = (ask) => {
  const last = ask.messages.at(-1);
  return `I got messages: ${ask.messages.length}. The last, from ${last.role}, says: ${String(last.content).trim().split("\n").join(" | ")}`;
};
const told = (ask) => `I got messages: ${ask.messages.length}. You told me: ${ask.messages.filter((m) => m.role === "user").map((m) => m.content).join(" / ")}`;

// The stand-in for the model server: the script's next answer for the newest message it knows, model "stand-in".
const server = createServer((request, response) => {
  let body = "";
  request.setEncoding("utf8").on("data", (chunk) => (body += chunk));
  request.on("end", async () => {
    const ask = JSON.parse(body || "{}");
    const send = (status, text, headers = {}) => response.writeHead(status, { "Content-Type": "application/json", ...headers }).end(text);
    if (ask.model !== "stand-in") return send(404, JSON.stringify({ error: { message: `model "${ask.model}" not found, try pulling it first` } }));
    const users = ask.messages.filter((m) => m.role === "user").map((m) => String(m.content).replaceAll(/<\/?text>/g, "").replaceAll(/<\/?text>/g, ""));
    const message = users.reverse().find((text) => script.has(text));
    const answers = script.get(message) ?? [heard];
    asked.set(message, (asked.get(message) ?? 0) + 1);
    let reply = answers.length > 1 ? answers.shift() : answers[0];
    reply = typeof reply === "function" ? reply(ask, request.headers) : reply;
    reply = typeof reply === "string" ? { text: reply } : reply;
    if (reply.status) return send(reply.status, reply.text, reply.headers);
    if (reply.hang) return; // it says nothing: the chat must stop waiting by itself
    let text = reply.text ?? "";
    let finish = "stop";
    if (Number.isInteger(ask.max_tokens) && 0 < ask.max_tokens * 4 && ask.max_tokens * 4 < text.length) {
      text = text.slice(0, ask.max_tokens * 4);
      finish = "length";
    }
    const tokens = (words) => Math.ceil(String(words).length / 4);
    const usage = { prompt_tokens: ask.messages.reduce((sum, m) => sum + tokens(m.content), 0), completion_tokens: tokens(text) };
    if (!ask.stream) {
      if (reply.watch) notes.push([message, "the stand-in: the request did not ask for a stream"]);
      return send(200, JSON.stringify({ choices: [{ message: { role: "assistant", content: text }, finish_reason: finish }], usage }));
    }
    // Server-sent events: a comment, the words in pieces, why it ended, the tokens if asked, then [DONE].
    response.writeHead(200, { "Content-Type": "text/event-stream" }).write(": the stand-in is writing\n\n");
    const event = (data) => response.write(`data: ${JSON.stringify(data)}\n\n`);
    const pieces = text.split(/(?<= )/);
    const before = printed.length;
    for (const [i, piece] of pieces.entries()) {
      let line = `data: ${JSON.stringify({ choices: [{ delta: { content: piece } }] })}\n\n`;
      if (i === 1 && reply.watch) {
        // Half of this line now, the rest once the first piece is on the screen, or after 2 seconds.
        response.write(line.slice(0, 20));
        line = line.slice(20);
        let seen = false;
        for (let wait = 0; wait < 200 && !seen; wait++) {
          seen = printed.slice(before).includes(pieces[0].trim());
          if (!seen) await new Promise((done) => setTimeout(done, 10));
        }
        notes.push([message, `the stand-in sent ${pieces.length} pieces. The first was on the screen before the rest was sent: ${seen ? "yes" : "no"}`]);
      }
      response.write(line);
      if (reply.stall && i === 1) return; // it stops half way and says nothing more
    }
    // The connection closes once the pieces are out (Node may hold writes until later): no reason and no [DONE].
    if (reply.cut) return response.write(": cut\n\n", () => request.socket.end());
    event({ choices: [{ delta: {}, finish_reason: finish }] });
    if (ask.stream_options?.include_usage) event({ choices: [], usage });
    response.end("data: [DONE]\n\n");
  });
});
await new Promise((done) => server.listen(0, "127.0.0.1", done));
const url = `http://127.0.0.1:${server.address().port}/v1`;
const spare = createServer(); // a free port, with no server on it
await new Promise((done) => spare.listen(0, "127.0.0.1", done));
const nowhere = `http://127.0.0.1:${spare.address().port}/v1`;
await new Promise((done) => spare.close(done));
let deadline = Date.now() + 25000; // for all the chats together

// Addresses and the key differ on each computer, so the print names none. A control character shows as its code.
const clean = (text) => [[url, "the stand-in"], [nowhere, "a closed port"], [KEY, "(the key)"]].reduce((t, [a, b]) => t.split(a).join(b), text)
  .replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/g, (c) => `<${c.charCodeAt(0).toString(16).padStart(2, "0")}>`);
const show = (about, text) => {
  for (const line of text.split("\n")) if (line.trim()) said.push([about, line.trimEnd()]);
};

// Start the chat with the lines; print each it read ("you> " comes before each) as "> line", then its answer.
async function session(title, lines, { args = [], key = true } = {}) {
  const timeout = Math.min(10000, deadline - Date.now());
  if (timeout < 500) {
    // out of time, or a chat before did not stop
    if (deadline) said.push(["always", "the check ran out of time: the chat took too long to answer"]);
    deadline = 0;
    return;
  }
  printed = "";
  // The stand-in is on this computer: never reached through a proxy, whatever the machine's proxy settings.
  const loopback = "127.0.0.1,localhost,::1";
  const env = { ...process.env, CHAT_API_KEY: key ? KEY : "", NO_PROXY: loopback, no_proxy: loopback };
  const { err, code } = await new Promise((done) => {
    const child = spawn(process.execPath, [CHAT, ...args, "--url", url, "--model", "stand-in", "--quick"], { cwd: folder, env });
    let err = "";
    child.stdout.setEncoding("utf8").on("data", (chunk) => (printed += chunk));
    child.stderr.setEncoding("utf8").on("data", (chunk) => (err += chunk));
    child.stdin.on("error", () => {});
    child.stdin.end(lines.map(([, line]) => `${line}\n`).join(""));
    const timer = setTimeout(() => {
      child.kill();
      done({ err, code: null });
    }, timeout);
    child.on("close", (code) => {
      clearTimeout(timer);
      done({ err, code: code ?? 1 });
    });
  });
  if (printed.includes(KEY)) said.push(["always", "the chat printed the key from CHAT_API_KEY: a key must never be printed"]);
  const parts = clean(printed).split("you> ");
  if (!title) show("always", parts[0]); // the main chat's first lines are printed at every step
  const read = Math.min(parts.length - 1, lines.length);
  for (const [i, [about, line]] of lines.slice(0, read).entries()) {
    if (about === "hidden") continue;
    if (title && about !== lines[i - 1]?.[0]) said.push([about, title]);
    said.push([about, `> ${line}`.trimEnd()]);
    show(about, parts[i + 1]);
    for (const [message, note] of notes) if (line === message || line === `/extract ${message}`) said.push([about, note]);
  }
  notes.length = 0;
  if (read < lines.length && code === 0) said.push([lines[read][0], "(the chat stopped there and read no more lines)"]);
  // A crash's line, as "TypeError: ..." or "[TypeError: ...] {", with each path in it cut to its file's name.
  const crash = err.split("\n").find((line) => /^\[?[A-Za-z]*Error\b/.test(line))?.replace(/^\[(.*)\] \{$/, "$1");
  if (crash) said.push(["always", `the chat crashed: ${clean(crash.trim()).replace(/(['"])[^'"]*[\\/]([^\\/'"]*)\1/g, "$1$2$1")}`]);
  if (code === null) {
    deadline = 0;
    said.push(["always", "the chat did not stop when its input ended, so the check stopped there"]);
  } else if (code) said.push(["always", `the chat stopped with code ${code}`]);
}

// The main chat: each step's lines in turn, each after a /reset the print leaves out.
const main = [];
const group = (about, lines) => main.push(["hidden", "/reset"], ...lines.map((line) => [about, line]));
group("read-messages", ["/help", "", pick(["hello", "hi there"]), pick(["/weather", "/joke", "/undo"])]);
group("ask-the-model", [pick(["hey", "hi"]), pick(["what is 6 times 7?", "what is the capital of France?", "is water wet?"])]);
const name = pick(["Ada", "Grace", "Linus"]);
answer(`my name is ${name}`, told);
answer("what is my name?", told);
group("keep-the-conversation", [`my name is ${name}`, "what is my name?", "/reset", "what is my name?"]);
const first = (ask) => `I got messages: ${ask.messages.length}. The first, from ${ask.messages[0].role}, says: ${ask.messages[0].content}`;
const who = pick(["who are you?", "how should you answer?"]);
answer(who, first);
group("a-system-prompt", [who, "/system", `/system ${pick(["Answer like a pirate.", "Answer in rhyme."])}`, who, "/reset", who]);
const crashed = pick(["tell me a joke", "write a poem"]);
answer(crashed, { status: 500, text: '{"error": {"message": "the model crashed while loading"}}' });
const gateway = pick(["what time is it?", "how are you?"]);
answer(gateway, { status: 502, text: "Bad Gateway\n<html><body>the proxy got no answer</body></html>" });
const empty = pick(["say nothing", "be quiet"]);
answer(empty, { status: 400, text: '{"error": "the request is not valid: messages must alternate"}' });
answer("are you still there?", heard);
group("when-it-fails", [crashed, gateway, empty, "are you still there?"]);
group("switch-the-model", ["/model", `/model ${pick(["llama9", "qwen-huge"])}`, "hello there", "/model stand-in", "hello again"]);
answer("do you see my key?", (ask, headers) => {
  const got = headers.authorization;
  if (got === `Bearer ${KEY}`) return "Yes: your key came, in the header Authorization: Bearer.";
  return got ? "A key came, but not the one you set." : "No: the request came with no key.";
});
group("an-api-key", ["do you see my key?"]);
const [story, opening] = pick([["tell me a story", "Lanterns"], ["tell me about the night", "Fireflies"], ["describe the sky", "Stars"]]);
answer(story, { text: `${opening} glow in the dark, one by one, until the whole street is bright.`, watch: true });
const cut = pick(["explain the stars", "explain the tides"]);
answer(cut, { text: "This answer stops in the mid", cut: true });
group("stream-the-answer", [story, cut, "are you still there?"]);
group("count-the-tokens", ["/usage", pick(["count this", "one more"]), "/usage"]);
const busy = pick(["are you busy?", "is it my turn?"]);
const tooMany = { status: 429, text: '{"error": {"message": "too many requests"}}' };
answer(busy, { ...tooMany, headers: { "Retry-After": pick(["3", "5", "7"]) } }, { status: 503, text: '{"error": {"message": "the model is loading"}}' }, "Thanks for waiting.");
const later = pick(["try much later", "is the line long?"]);
answer(later, { ...tooMany, headers: { "Retry-After": "120" } });
group("try-again-when-busy", [busy, later]);
answer("which settings came?", (ask) => {
  const got = ["temperature", "top_p", "max_tokens", "seed", "stop"].filter((name) => name in ask).map((name) => `${name} ${JSON.stringify(ask[name])}`);
  return `I got: ${got.join(", ") || "no settings"}.`;
});
const long = pick(["tell me everything", "say a lot"]);
answer(long, "Here is everything I know about the sea and the sky.");
group("settings-for-each-request", [`/set temperature ${pick(["0.2", "0.7", "1"])}`, "which settings came?", "/set max_tokens 4", long, "/set max_tokens"]);
const talk = ["first", "second", "third"].map((nth) => `the ${nth} thing I want to say`);
for (const line of talk) answer(line, (ask) => `I got messages: ${ask.messages.length}. The first is from ${ask.messages[0].role}.`);
group("trim-the-history", ["/budget", `/budget ${pick([40, 45])}`, ...talk, "/budget 3000"]);
const colour = pick(["red", "green", "blue"]);
const file = pick(["chat.json", "talk.json", "saved.json"]);
answer(`my favourite colour is ${colour}`, "I will remember that.");
group("save-the-conversation", [`my favourite colour is ${colour}`, `/save ${file}`, "/save no/such/folder/chat.json"]);
const paint = pick(["paint it red", "make it bright"]);
answer(paint, "Here it is: \u001b[31mred\u001b[0m\rDone.");
const trap = pick(["clear my screen", "hide this"]);
answer(trap, { status: 503, text: JSON.stringify({ error: { message: "busy \u001b[2J\u001b[H" } }) });
group("show-only-text", [paint, trap]);
main.push(["read-messages", "/exit"], ["read-messages", "/help"]);
await session("", main);
try {
  const saved = JSON.parse(fs.readFileSync(join(folder, file), "utf8"));
  said.push(["save-the-conversation", `${file} on disk: model ${saved.model}; messages from ${saved.messages.map((m) => m.role).join(", ")}`]);
} catch {
  said.push(["save-the-conversation", `${file} is not on disk as JSON`]);
}
// One message: on Windows each refused try can take a second or two.
const alone = [["when-it-fails", pick(["are you there?", "hello?"])]];
alone[0][0] = "try-again-when-busy";
alone.push(["count-the-tokens", "/usage"]);
await session("(another chat: its server is not there, and it has no key)", alone, { args: ["--url", nowhere], key: false });
const awake = pick(["are you awake?", "can you hear me?"]);
answer(awake, { hang: true });
const halfway = pick(["tell me a long story", "count to a hundred"]);
answer(halfway, { text: "Once upon a time, far away, there lived a fox.", stall: true });
await session("(another chat, started with --timeout 0.5)", [["a-time-limit", awake], ["a-time-limit", halfway]], { args: ["--timeout", "0.5"] });
said.push(["a-time-limit", `the stand-in got the first message ${asked.get(awake) === 1 ? "once" : `${asked.get(awake)} times`}`]);
// The chat started again, to load what it saved, and two files that are not a saved conversation.
fs.writeFileSync(join(folder, "broken.json"), '{"model": "stand-in", "messages": [');
fs.writeFileSync(join(folder, "other.json"), '{"model": "stand-in", "messages": [{"role": "tool", "content": "hi"}]}');
answer("what is my favourite colour?", told);
const loads = [`/load ${file}`, "what is my favourite colour?", "/load broken.json", "/load other.json", "/load missing.json"];
await session("(the chat, started again)", loads.map((line) => ["load-a-conversation", line]));
server.closeAllConnections();
try {
  fs.rmSync(folder, { recursive: true, force: true });
} catch {}

// What this step adds is printed whole. Every other line goes into one line with a fingerprint (a hash), so the
// print stays short. With --all, every line is printed, after a first line that says this print is only to look at.
const every = process.argv[4] === "--all";
const shown = ([about]) => every || about === "always" || about === step;
if (every) console.log("all lines, printed with --all: never send this print, send the one without --all");
for (const line of said) if (shown(line)) console.log(line[1]);
const rest = said.filter((line) => !shown(line)).map(([, text]) => text);
if (rest.length) {
  const digest = createHash("sha256").update(rest.join("\n"), "utf8").digest("hex").slice(0, 8);
  console.log(`${rest.length} more lines (earlier steps' answers and the logs), fingerprint ${digest}: to see them, add --all at the end of the check command`);
}
process.exit(0);
