// tr: a test runner, written from nothing, with no library.
// It runs the tests of every file whose name ends in .check.ts. Start it in a folder with: node tr.ts
import { readdirSync } from "node:fs";
import { resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";

type Fn = () => unknown;
type Test = { name: string; fn: Fn };
const tests: Test[] = [];

// test(name, fn) adds a test to the list. It is a global, so a test file needs no import.
function test(name: string, fn: Fn) {
  tests.push({ name, fn });
}
Object.assign(globalThis, {
  test,
});

// Every file under this folder whose name ends in .check.ts, with / between folders, sorted: the same order on every
// machine. Folders whose names start with a dot, and node_modules, are skipped.
const files = readdirSync(".", { recursive: true, encoding: "utf8" })
  .map((path) => path.split(sep).join("/"))
  .filter((path) => path.endsWith(".check.ts"))
  .filter((path) => !path.split("/").some((part) => part.startsWith(".") || part === "node_modules"))
  .sort();
if (!files.length) console.log("no test files found");

// Print a line under its file's path, which comes once, before the file's first line.
let shown = "";
function say(path: string, line: string) {
  if (shown !== path) console.log((shown = path));
  console.log(`  ${line}`);
}

// Why a test failed, in one line.
const why = (error: unknown) => (error instanceof Error ? `${error.name}: ${error.message}` : String(error));

// Load each file: it adds its tests to the list, which then holds that file's tests alone.
for (const path of files) {
  tests.length = 0;
  await import(pathToFileURL(resolve(path)).href);
  for (const t of tests) {
    let failure = "";
    try {
      t.fn();
    } catch (error) {
      failure = why(error);
    }
    say(path, failure ? `fail ${t.name}: ${failure}` : `pass ${t.name}`);
  }
}
