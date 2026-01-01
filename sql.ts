// sql: a small SQL database, written from nothing, with no library.
// You type a statement, such as SELECT * FROM people, and it answers. Start it with: node sql.ts
import { createInterface } from "node:readline";
console.log("sql: ready. It knows no statement yet, and .exit stops it.");
const ask = () => process.stdin.isTTY && process.stdout.write("sql> "); // the prompt shows only at a terminal
ask();
createInterface({ input: process.stdin }).on("line", (line) => {
  const text = line.trim();
  if (text === ".exit") process.exit(0);
  if (text) console.log(`sql does not know ${text.split(" ")[0]} yet.`);
  ask();
});
