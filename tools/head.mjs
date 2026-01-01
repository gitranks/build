// head: writes the first line it reads, then stops at once, without reading the rest.
import { writeSync } from "node:fs";

let text = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (piece) => {
  text += piece;
  const end = text.indexOf("\n");
  if (end < 0) return;
  writeSync(1, text.slice(0, end + 1));
  process.exit(0);
});
process.stdin.on("end", () => writeSync(1, text));
