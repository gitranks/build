// The quiet check: it starts your client once and sends it commands made from the seed. The servers it connects
// to are ours: .gitranks/server.mjs, and a broken one. It prints what the client said and decides nothing:
// GitRanks compares the print with what it expects.
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";

const step = process.argv[2] ?? "";
const seed = (process.argv[3] ?? "1").replace(/[^A-Za-z0-9]/g, "") || "1";
let n = 1;
for (const ch of seed) n = (n * 31 + ch.charCodeAt(0)) % 2147483647;
const pick = (list) => list[(n = (n * 48271) % 2147483647 || 1) % list.length];
const said = []; // each line to print, with the step it is about, or "always"
const sent = []; // each command for the client, with the step it is about
const add = (about, ...commands) => sent.push(...commands.map((command) => [about, command]));
const S = `node .gitranks/server.mjs --seed ${seed}`;

add("read-commands", "help", "", `${pick(["fly", "hello", "list"])} away`);
add("start-a-server", `connect ${pick(["nothing-here", "no-such-server"])}`, "connect", `connect ${S}`);
add("send-a-request", "request ping", "request tools/list", `request ${pick(["tools/lst", "hello", "Ping"])}`);
// A server that writes a line that is not JSON, then a line to its log, and stops.
const BROKEN = `node -e "console.log('${pick(["hello", "ready", "started"])}'); console.error('example: broken'); process.exit(3)"`;
add("when-the-server-breaks", `connect ${BROKEN}`, "request ping");
add("say-hello", `connect ${S} --old`, `connect ${S}`, "request logging/setLevel");
add("every-page", "tools");
const [a, b] = pick([[2, 3], [40, 2], [-7, 12]]);
add("call-a-tool", `call add {"a": ${a}, "b": ${b}}`, 'call add {"a": 1,', "call", `request ping ${pick(["[1, 2]", "7", "null"])}`);
add("pictures-and-links", `call draw {"shape": "${pick(["star", "moon", "cat"])}"}`);
add("when-a-tool-fails", `call add {"a": "${pick(["two", "2", "x"])}", "b": 2}`, `call ${pick(["subtract", "ad", "Add"])} {}`);
add("a-time-limit", "timeout 0.2", "call sleep", `timeout ${pick(["5", "10", "20"])}`, "call heard", `timeout ${pick(["soon", "0", "-1"])}`);
add("messages-from-the-server", `call countdown {"from": ${pick([2, 3, 4])}}`, "call launch", "call heard");
add("read-resources", "resources", "read notes://todo", "read pictures://dot", `read notes://${pick(["done", "old", "x"])}`);
const code = pick(["x = 1", "print(x)", "let y = 2"]);
add("get-prompts", "prompts", `prompt review {"code": "${code}", "focus": "${pick(["bugs", "names", "speed"])}"}`, "prompt review");
add("stop-it-cleanly", "disconnect");
// A server with tools alone, that does not stop when its input ends.
add("read-resources", `connect ${S} --minimal`, "resources", "read notes://todo");
add("get-prompts", "prompts");
add("stop-it-cleanly", "timeout 0.2", "disconnect", "disconnect", "timeout 10");
add("text-you-can-not-trust", `connect ${S}`, "tools");
add("stop-it-cleanly", "exit", "help");

// Start the client once and send it every command. It and the servers it starts get 20 seconds in all.
function start(lines) {
  return new Promise((done) => {
    const child = spawn(process.execPath, ["client.ts"]);
    let out = "";
    let err = "";
    child.stdout.setEncoding("utf8").on("data", (chunk) => (out += chunk));
    child.stderr.setEncoding("utf8").on("data", (chunk) => (err += chunk));
    child.stdin.on("error", () => {});
    child.stdin.end(lines.map((line) => line + "\n").join(""));
    const timer = setTimeout(() => {
      child.kill();
      done({ out, err, code: null });
    }, 20000);
    child.on("close", (code) => {
      clearTimeout(timer);
      done({ out, err, code: code ?? 1 });
    });
  });
}

// Before each step's commands goes a word the client does not know, #mark and a number: where its answer is
// printed shows where that step's answers start.
const groups = [];
const input = [];
for (const [about, command] of sent) {
  if (groups.at(-1)?.about !== about) {
    input.push(`#mark${groups.length}`);
    groups.push({ about, commands: [], printed: [] });
  }
  groups.at(-1).commands.push(command);
  input.push(command);
}
const run = await start(input);
// A control character the client printed as it came shows as ^ and a letter, such as ^[ for escape. An escape the
// client printed, such as \u001b, shows as U+001B: no backslash, so an agent copies it back as it is.
const visible = (line) =>
  line
    .replace(/[\u0000-\u001f\u007f]/g, (c) => `^${String.fromCharCode(c.charCodeAt(0) ^ 64)}`)
    .replace(/\\u([0-9a-fA-F]{4})/g, (_, hex) => `U+${hex.toUpperCase()}`);
let at = 0;
for (const line of run.out.split("\n")) {
  const mark = /#mark(\d+)\b/.exec(line);
  if (mark) at = Number(mark[1]);
  else if (line.trim() && groups[at]) groups[at].printed.push(visible(line.trimEnd()));
}
if (!groups.length) said.push(["what-you-will-build", "sent: nothing"], ...run.out.split("\n").filter((line) => line.trim()).map((line) => ["what-you-will-build", line]));
for (const { about, commands, printed } of groups) {
  said.push([about, `sent: ${commands.join(" | ")}`], ...printed.slice(0, 12).map((line) => [about, line]));
}
// What the client wrote to its standard error: the servers' logs, and the line of a crash, with its paths cut.
said.push(["show-the-server-log", "sent: no new command; here is the client's standard error, where the servers' logs go:"]);
for (const line of run.err.split("\n")) {
  if (line.includes("example: ")) said.push(["show-the-server-log", visible(line.trimEnd())]);
  else if (/^[A-Za-z]*Error\b/.test(line)) {
    const cut = line.trim().replace(/(['"])[^'"]*[\\/]([^\\/'"]*)\1/g, "$1$2$1").replace(/(?:[A-Za-z]:)?[\\/]\S*[\\/]([^\\/\s]+)/g, "$1");
    said.push(["always", `the client crashed: ${cut}`]);
  }
}
if (run.code === null) said.push(["always", "the client did not stop when its input ended, so the check stopped it after 20 seconds"]);
else if (run.code !== 0) said.push(["always", `the client stopped with code ${run.code}`]);

// This step's lines in full; the rest folded into one line with a fingerprint. --all prints every line.
const every = process.argv[4] === "--all";
const shown = ([about]) => every || about === "always" || about === step;
if (every) console.log("all lines, printed with --all: never send this print, send the one without --all");
// A client that prints too much is cut: 250 characters a line, 12 lines and 1,700 characters for the step.
const cut = (text) => (Array.from(text).length > 250 ? `${Array.from(text).slice(0, 250).join("")}...` : text);
let mine = said.filter(([about]) => every || about === step).map(([, text]) => (every ? text : cut(text)));
const kept = [];
let size = 0;
for (const text of mine.slice(0, every ? mine.length : 12)) {
  if (!every && (size += text.length + 1) > 1700) break;
  kept.push(text);
}
if (kept.length < mine.length) mine = [...kept.slice(0, 11), `${mine.length - Math.min(kept.length, 11)} more lines of this step, cut here`];
for (const text of mine) console.log(text);
if (!every) for (const [about, text] of said) if (about === "always") console.log(text);
const other = said.filter((line) => !shown(line)).map(([, text]) => text);
if (other.length) {
  const digest = createHash("sha256").update(other.join("\n"), "utf8").digest("hex").slice(0, 8);
  console.log(`${other.length} more lines (earlier steps' answers and the logs), fingerprint ${digest}: to see them, add --all at the end of the check command`);
}
process.exit(0);
