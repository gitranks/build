// sql: a small SQL database, written from nothing, with no library.
// You type a statement, such as SELECT * FROM people, and it answers. Start it with: node sql.ts
import { createInterface } from "node:readline";

// What sql knows, as .help shows it.
const HELP = [
  ".help  .exit",
];

// An error in what was typed: sql says it and goes on. Any other error is a bug, and it stops sql.
class SqlError extends Error {}
function fail(message: string): never {
  throw new SqlError(message);
}

// Run one statement, and give back the answer.
function run(sql: string): string {
  fail(`unknown statement ${sql.split(/\s+/)[0].toLowerCase()}`);
}
// A line that starts with a dot is a command for sql itself.
function command(line: string): string {
  if (line === ".help") return HELP.join("\n");
  fail(`unknown command ${line.split(" ")[0]}`);
}

console.log("sql: ready. Type .help for the commands.");
const ask = () => process.stdin.isTTY && process.stdout.write("sql> "); // the prompt shows only at a terminal
ask();
createInterface({ input: process.stdin }).on("line", (line) => {
  const text = line.trim();
  if (text === ".exit") process.exit(0);
  try {
    if (text) console.log(text.startsWith(".") ? command(text) : run(text));
  } catch (e) {
    if (!(e instanceof SqlError)) throw e;
    console.log(`error: ${e.message}`);
  }
  ask();
});
