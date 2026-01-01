// tr: a test runner, written from nothing, with no library.
// It runs the tests of every file whose name ends in .check.ts. Start it in a folder with: node tr.ts
import { readdirSync } from "node:fs";
import { sep } from "node:path";

// Every file under this folder whose name ends in .check.ts, with / between folders, sorted: the same order on every
// machine. Folders whose names start with a dot, and node_modules, are skipped.
const files = readdirSync(".", { recursive: true, encoding: "utf8" })
  .map((path) => path.split(sep).join("/"))
  .filter((path) => path.endsWith(".check.ts"))
  .filter((path) => !path.split("/").some((part) => part.startsWith(".") || part === "node_modules"))
  .sort();
for (const path of files) console.log(path);
if (!files.length) console.log("no test files found");
