// tok: a tokenizer that learns its pieces of text by byte pair encoding, written from nothing, with no library.
// You train it on a text, then encode turns any text into token ids. Start it with: node tok.ts

// The commands tok knows, as help shows them.
const HELP = [
  "help                   this list",
  "exit                   stop tok",
];

// Answer one command with one line. The first word is the command, the rest its text.
function run(line: string): string {
  const name = line.split(" ")[0];
  if (name === "help") return HELP.join("\n");
  return `unknown command: ${name}. Type help for the list.`;
}

console.log("tok: ready. Type help for the commands.");
// The prompt tok> shows only when you type at a terminal, not when another program sends the commands.
const ask = () => process.stdin.isTTY && process.stdout.write("tok> ");
// A line ends at \n, and spaces, tabs and line ends at its two ends are cut, as in Python.
function answer(line: string) {
  const words = line.replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, "");
  if (words.split(" ")[0] === "exit") process.exit(0);
  if (words) console.log(run(words));
  ask();
}
ask();
let pending = "";
process.stdin.setEncoding("utf8").on("data", (chunk) => {
  const lines = (pending + chunk).split("\n");
  pending = lines.pop() ?? "";
  for (const line of lines) answer(line);
}).on("end", () => pending && answer(pending));
