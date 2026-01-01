// tr: a test runner, written from nothing, with no library.
// It runs the tests of every file whose name ends in .check.ts. Start it in a folder with: node tr.ts
import { readdirSync } from "node:fs";
import { resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";

type Fn = () => unknown;
type Group = { name: string; before: Fn[]; after: Fn[] };
type Test = { name: string; fn: Fn; groups: Group[]; mode: string; ms: number };
const tests: Test[] = [];
let groups: Group[] = [];

// A failure the runner reports itself, such as expect's: it is shown as its message alone.
class Failure extends Error {}

// test(name, fn) adds a test to the list. It is a global, so a test file needs no import.
function test(name: string, fn: Fn, ms = 1000, mode = "") {
  const names = groups.map((group) => group.name).filter(Boolean);
  tests.push({ name: [...names, name].join(" > "), fn, groups: [...groups], mode, ms });
}
test.skip = (name: string, fn: Fn) => test(name, fn, 1000, "skip");
test.only = (name: string, fn: Fn) => test(name, fn, 1000, "only");

// describe(name, body) names a group: the tests that body adds carry the group's name before their own.
function describe(name: string, body: Fn) {
  groups.push({ name, before: [], after: [] });
  try {
    body();
  } finally {
    groups.pop();
  }
}
// A hook runs before or after each test of its group, and of every group inside it.
const beforeEach = (fn: Fn) => groups.at(-1)?.before.push(fn);
const afterEach = (fn: Fn) => groups.at(-1)?.after.push(fn);

// A mock: a function that records the arguments of each call in calls, and answers what impl answers.
function mock(impl: (...args: unknown[]) => unknown = () => undefined) {
  const fake = Object.assign(function (this: unknown, ...args: unknown[]) {
    fake.calls.push(args);
    return fake.impl.apply(this, args);
  }, { calls: [] as unknown[][], impl });
  const answers = {
    returns: (value: unknown) => Object.assign(fake, { impl: () => value }),
    throws: (error: unknown) => Object.assign(fake, { impl: () => { throw error; } }),
  };
  return Object.assign(fake, answers);
}
const restores: Fn[] = [];

// A spy: the object's method becomes a mock that calls the real method, so each call is recorded.
function spyOn(object: Record<string, any>, name: string) {
  const real = object[name];
  const spy = mock(function (this: unknown, ...args: unknown[]) {
    return real.apply(this, args);
  });
  object[name] = spy;
  spy.restore = () => {
    object[name] = real;
  };
  restores.push(spy.restore);
  return spy;
}

// A value as JSON, the same in both languages: "a" with its quotes, [1,2], and nothing for a missing one.
const show = (value: unknown) => (value === undefined ? "nothing" : (JSON.stringify(value) ?? String(value)));
const calls = (count: number) => (count === 1 ? "1 call" : count ? `${count} calls` : "no calls");

// Where two values first differ, such as at .tags[1]: expected "b", received "c". Empty when they are equal.
function differ(got: any, want: any, at = ""): string {
  if (Object.is(got, want)) return "";
  const both = [got, want].every((value) => value && typeof value === "object");
  if (both && Array.isArray(got) === Array.isArray(want)) {
    for (const key of new Set([...Object.keys(got), ...Object.keys(want)])) {
      const difference = differ(got[key], want[key], Array.isArray(got) ? `${at}[${key}]` : `${at}.${key}`);
      if (difference) return difference;
    }
    return "";
  }
  return `${at ? `at ${at}: ` : ""}expected ${show(want)}, received ${show(got)}`;
}

// expect(got).toBe(want) throws a Failure that says what was expected and what came.
function expect(got: any) {
  return {
    toBe(want: unknown) {
      if (!Object.is(got, want)) throw new Failure(`expected ${show(want)}, received ${show(got)}`);
    },
    toEqual(want: unknown) {
      const difference = differ(got, want);
      if (difference) throw new Failure(difference);
    },
    toHaveBeenCalledTimes(times: number) {
      if (got.calls.length !== times) throw new Failure(`expected ${calls(times)}, received ${calls(got.calls.length)}`);
    },
    toHaveBeenCalledWith(...args: unknown[]) {
      if (got.calls.some((call: unknown[]) => !differ(call, args))) return;
      throw new Failure(`expected a call with ${show(args)}, received ${got.calls.length ? show(got.calls) : "no calls"}`);
    },
  };
}
Object.assign(globalThis, {
  test,
  expect,
  describe,
  beforeEach,
  afterEach,
  mock,
  spyOn,
});

// The words after tr that are not flags, such as tr adds: only tests whose full name holds them run.
const args = process.argv.slice(2);
// --seed 42 shuffles the tests of each file: the same seed gives the same order, here and in Python.
const at = args.indexOf("--seed");
const seed = at < 0 ? "" : (args.splice(at, 2)[1] ?? "");
if (at >= 0 && !/^[1-9][0-9]{0,8}$/.test(seed)) {
  console.log("usage: --seed <a whole number, such as 42>");
  process.exit(2);
}
let n = Number(seed);
function shuffle() {
  for (let i = tests.length - 1; i > 0; i--) {
    const j = (n = (n * 48271) % 2147483647) % (i + 1);
    [tests[i], tests[j]] = [tests[j], tests[i]];
  }
}
const wanted = args.filter((arg) => !arg.startsWith("--")).join(" ");
const bail = args.includes("--bail");

// Every file under this folder whose name ends in .check.ts, with / between folders, sorted: the same order on every
// machine. Folders whose names start with a dot, and node_modules, are skipped.
const files = readdirSync(".", { recursive: true, encoding: "utf8" })
  .map((path) => path.split(sep).join("/"))
  .filter((path) => path.endsWith(".check.ts"))
  .filter((path) => !path.split("/").some((part) => part.startsWith(".") || part === "node_modules"))
  .sort();

// Print a line under its file's path, which comes once, before the file's first line.
let shown = "";
function say(path: string, line: string) {
  if (shown !== path) console.log((shown = path));
  console.log(`  ${line}`);
}

// Where the error came from: the first line of its stack in the test file, as path:line.
function where(error: unknown, path: string) {
  const stack = String((error as Error)?.stack).replaceAll("\\", "/");
  // A file loaded as a URL shows a space as %20 in its stack.
  const name = stack.includes(`/${path}:`) ? path : encodeURI(path);
  const at = stack.indexOf(`/${name}:`);
  return at < 0 ? "" : ` (${path}:${Number.parseInt(stack.slice(at + name.length + 2))})`;
}

// Why a test failed, in one line.
function why(error: unknown, path: string) {
  if (error instanceof Failure) return error.message + where(error, path);
  return (error instanceof Error ? `${error.name}: ${error.message}` : String(error)) + where(error, path);
}

// Run a test or a hook, and fail it with a Failure when it has not ended within its time.
async function within(fn: Fn, ms: number) {
  let timer;
  const late = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Failure(`timed out after ${ms} ms`)), ms);
  });
  try {
    await Promise.race([fn(), late]);
  } finally {
    clearTimeout(timer);
  }
}

let passed = 0;
let failed = 0;
let skipped = 0;
if (seed) console.log(`shuffled with seed ${seed}`);

// Load each file: it adds its tests to the list, which then holds that file's tests alone.
for (const path of files) {
  if (bail && failed) break;
  tests.length = 0;
  groups = [{ name: "", before: [], after: [] }];
  try {
    await import(pathToFileURL(resolve(path)).href);
  } catch (error) {
    failed++;
    say(path, `fail could not load: ${why(error, path)}`);
    continue;
  }
  if (seed) shuffle();
  const only = tests.some((t) => t.mode === "only");
  for (const t of tests) {
    if (bail && failed) break;
    if (!t.name.includes(wanted)) continue;
    if (t.mode === "skip" || (only && t.mode !== "only")) {
      skipped++;
      say(path, `skip ${t.name}`);
      continue;
    }
    let failure = "";
    try {
      for (const group of t.groups) for (const hook of group.before) await within(hook, t.ms);
      await within(t.fn, t.ms);
    } catch (error) {
      failure = why(error, path);
    }
    // The after hooks run even when the test failed, the innermost group's first.
    for (const group of t.groups.toReversed()) {
      for (const hook of group.after) {
        try {
          await within(hook, t.ms);
        } catch (error) {
          failure ||= why(error, path);
        }
      }
    }
    // Every spy of the test is put back, the last one first, so the next test meets the real methods.
    while (restores.length) restores.pop()?.();
    if (failure) failed++;
    else passed++;
    say(path, failure ? `fail ${t.name}: ${failure}` : `pass ${t.name}`);
  }
}
if (bail && failed) console.log("stopped at the first failure (--bail)");

// The counts that are not zero, then an exit code a script or CI can read: 1 when a test failed or none ran.
const counts = [`${passed} passed`, `${failed} failed`, `${skipped} skipped`].filter((count) => !count.startsWith("0 "));
console.log(counts.join(", ") || "no tests found");
process.exit(failed || !(passed || skipped) ? 1 : 0);
