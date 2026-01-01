// The quiet check of a step: it runs sql with statements made from the seed and prints what sql answered.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const step = process.argv[2] ?? "";
let n = 1;
for (const ch of process.argv[3] ?? "1") n = (n * 31 + ch.charCodeAt(0)) % 2147483647;
const pick = (list) => list[(n = (n * 48271) % 2147483647 || 1) % list.length];
const said = []; // each line to print, with the step it is about, "setup" or "always"
const root = fs.mkdtempSync(join(tmpdir(), "sql-check-"));
let folders = 0;
const folder = () => fs.mkdirSync(join(root, String(++folders)), { recursive: true });
const SQL = resolve("sql.ts");

// One run of sql: the setup, then each group of statements after .check, whose error says whose answers follow
// (a plain run: one group, no .check). All the runs get 20 s, 10 under the replay's; a sql that does not stop ends it.
const deadline = Date.now() + 20000;
let stopped = false;
function run(groups, { setup = [], dir = folder(), quiet = false, plain = false, files = [], head = "setup" } = {}) {
  const timeout = Math.min(5000, deadline - Date.now());
  if (stopped || timeout < 500) {
    if (!stopped) said.push(["always", "the check ran out of time: sql took too long to answer"]);
    return (stopped = true);
  }
  for (const file of files) if (fs.existsSync(file)) fs.copyFileSync(file, join(dir, file));
  if (setup.length) said.push(["setup", `set up: ${setup.join(" | ")}`]);
  const sent = (g) => said.push([groups[g][0], `sent: ${groups[g][1].join(" | ")}`]);
  const input = [...setup, ...groups.flatMap(([, lines]) => (plain ? lines : [".check", ...lines])), ""].join("\n");
  const out = spawnSync(process.execPath, [SQL], { cwd: dir, input, encoding: "utf8", timeout });
  let g = plain ? 0 : -1;
  if (plain) sent(0);
  for (const line of (out.stdout ?? "").split("\n")) {
    if (!plain && line.startsWith("error: unknown command .check") && g < groups.length - 1) sent(++g);
    else if (line.trim()) said.push([g < 0 ? head : quiet && line.startsWith("sql: ready") ? "setup" : groups[g][0], line.trimEnd()]);
  }
  for (g++; g < groups.length; g++) said.push([groups[g][0], `sent: ${groups[g][1].join(" | ")}`], [groups[g][0], "sql stopped before these statements"]);
  const crash = (out.stderr ?? "").split("\n").find((line) => /^[A-Za-z]*Error\b/.test(line));
  const cut = (line) => line.replace(/(['"])[^'"]*[\\/]([^\\/'"]*)\1/g, "$1$2$1").replace(/(?:[A-Za-z]:)?[\\/]\S*[\\/]([^\\/\s]+)/g, "$1");
  if (crash) said.push(["always", `sql crashed: ${cut(crash.trim())}`]);
  if (out.status === null) said.push(["always", "sql did not stop when its input ended, so the check stopped there"]);
  else if (out.status !== 0) said.push(["always", `sql stopped with code ${out.status}`]);
  stopped = out.status === null;
}
const one = (about, lines, options) => run([[about, lines]], { plain: true, ...options });

const size = (file) => (fs.existsSync(file) ? fs.statSync(file).size : 0);
function linesOf(about, file, start = 0) {
  const text = fs.existsSync(file) ? fs.readFileSync(file).subarray(start).toString("utf8") : "";
  for (const line of text.split("\n").filter((line) => line)) said.push([about, `${file.split(/[\\/]/).at(-1)}: ${line}`]);
}

one("what-you-will-build", [pick(["SELECT * FROM people", "CREATE TABLE t (a INT)", "DROP TABLE t"]), ".exit", "SELECT 1"]);
const commands = [".help", pick(["select * from t", "Drop table t"]), "", pick([".quit", ".show"]), ".exit", ".help"];
const early = [];
early.push(["split-into-tokens", [`.tokens SELECT name FROM t WHERE age >= ${pick([-7, -30])} AND name != 'it''s';`, ".tokens SELECT 'Ada", `.tokens a ${pick(["#", "@", "?"])} b`, "hello world"]]);
const t = pick(["books", "songs", "cities"]);
early.push(["read-a-statement", [`CREATE TABLE ${t} (id INT, name TEXT)`, pick(["CREATE TABLE t id INT", "CREATE t (id INT)"]), "CREATE TABLE t (id INT,"]]);
const P = "CREATE TABLE people (id INT, name TEXT, city TEXT, age INT)";
early.push(["create-a-table", [P, `CREATE TABLE ${t} (id INT)`, "CREATE TABLE people (id INT)", `CREATE TABLE x (a INT) ${pick(["extra", ";;"])}`]]);
const names = [pick(["Ada", "Grace", "Zoë"]), pick(["Alan", "Ken"]), pick(["Edsger", "Margaret"])];
early.push(["insert-rows", [`INSERT INTO people VALUES ${names.map((name, i) => `(${i + 1}, '${name}', 'Oslo', ${30 + i})`).join(", ")}`, "INSERT INTO pets VALUES (1)", "INSERT INTO people VALUES (4, 'Eve')", "INSERT INTO people VALUES (5, 'Bo', 'Oslo' 30)"]]);
early.push(["select-every-row", ["SELECT * FROM people", "SELECT * FROM peeple"]]);
early.push(["read-commands", commands]); // last: its .exit stops sql
run(early);
const later = [];
later.push(["pick-the-columns", [".read people.sql", `SELECT ${pick(["name, age", "city, name", "age, id, name"])} FROM people`, `.read ${pick(["missing.sql", "peeple.sql"])}`, "SELECT phone FROM people"]]);
const W = "SELECT name FROM people WHERE";
const [age, place, id] = [pick([30, 40, 50]), pick(["London", "Kyiv", "Helsinki"]), pick([2, 3, 4])];
later.push(["filter-with-where", [`${W} age > ${age}`, `SELECT name, age FROM people WHERE city = '${place}'`, `${W} age 30`]]);
later.push(["and-and-or", [`${W} city = '${place}' AND age > ${age} OR id = ${id}`, `${W} id = 1 OR id = ${id} AND age > 100`]]);
later.push(["order-and-limit", [`SELECT name, age FROM people ORDER BY age${pick([" DESC", ""])} LIMIT ${pick([2, 3])}`, `${W} age < 40 ORDER BY name`, "SELECT name FROM people LIMIT 'all'"]]);
later.push(["update-rows", [`UPDATE people SET age = ${pick([50, 60, 70])} WHERE id = ${id}`, "UPDATE people SET city = 'Oslo' WHERE age > 1000", "UPDATE people SET phone = 1", "SELECT * FROM people"]]);
later.push(["delete-rows", [`DELETE FROM people WHERE age > ${pick([55, 65, 80])}`, "SELECT name, age FROM people", "DELETE people"]]);
later.push(["check-the-types", ["INSERT INTO people VALUES ('six', 'Eve', 'Oslo', 30)", "INSERT INTO people VALUES (6, 'Eve', 'Oslo', '30')", "UPDATE people SET name = 7", `${W} age > '${age}'`, "CREATE TABLE t (a FLOAT)"]]);
later.push(["an-index", ["CREATE INDEX ON people (city)", "CREATE INDEX ON people (town)", "CREATE INDEX ON folks (city)", `${W} city = '${place}'`]]);
const E = "EXPLAIN SELECT * FROM people WHERE";
const changes = [`INSERT INTO people VALUES (6, 'Eve', '${place}', 30)`, `UPDATE people SET city = '${place}' WHERE id = 1`, "DELETE FROM people WHERE id = 5"];
later.push(["use-the-index", [`${E} city = '${place}'`, `${E} age = ${age} AND city = '${place}'`, `${E} age = ${age}`, ...changes, `SELECT id, name FROM people WHERE city = '${place}'`]]);
run(later, { files: ["people.sql"] });
const dir = folder();
const WAL = join(dir, "data.wal");
const note = pick(["buy milk", "call Ada", "fix bug"]);
one("a-log-on-disk", ["CREATE TABLE notes (id INT, text TEXT)", `INSERT INTO notes VALUES (1, '${note}')`], { dir, quiet: true });
linesOf("a-log-on-disk", WAL);
const second = [["a-log-on-disk", ["SELECT * FROM notes"]]]; // sql starts again: it reads the log back
second.push(["a-checkpoint", [`INSERT INTO notes VALUES (2, '${pick(["walk", "rest"])}')`, "CHECKPOINT"]]);
run(second, { dir, head: "a-log-on-disk" });
const lines = size(join(dir, "data.db")) ? fs.readFileSync(join(dir, "data.db"), "utf8").split("\n").length - 1 : 0;
said.push(["a-checkpoint", `data.db has ${lines || "no"} lines, data.wal ${size(WAL) ? `${size(WAL)} bytes` : "is empty"}`]);
const third = [["a-checkpoint", ["SELECT * FROM notes"]]]; // sql starts again: it reads data.db back
const before = size(WAL);
const word = pick(["draft", "maybe", "later"]);
third.push(["transactions", ["BEGIN", `UPDATE notes SET text = '${word}' WHERE id = 1`, "ROLLBACK", "SELECT text FROM notes WHERE id = 1", "BEGIN", `UPDATE notes SET text = '${word}' WHERE id = 2`, "COMMIT", "COMMIT"]]);
third.push(["survive-a-crash", ["BEGIN", "DELETE FROM notes"]]);
run(third, { dir });
linesOf("transactions", WAL, before);
const whole = size(WAL);
fs.appendFileSync(WAL, '["delete","notes",1]\n["delete","notes",2]'.slice(0, pick([25, 30, 35])));
said.push(["survive-a-crash", "the check added to data.wal what a crash in a COMMIT leaves: a change, part of another, no commit"]);
one("survive-a-crash", ["SELECT * FROM notes", `INSERT INTO notes VALUES (4, '${note}')`], { dir, quiet: true });
linesOf("survive-a-crash", WAL, whole);
const J = "FROM people JOIN pets ON people.id = pets.owner";
const joins = [["name-the-table", [`SELECT people.name, age FROM people WHERE people.id ${pick(["< 3", "> 3", "= 2"])}`, "SELECT people.name, pets.name FROM people"]]];
joins.push(["join-two-tables", [`SELECT people.name, pets.name ${J}`, `SELECT * FROM pets JOIN people ON owner = id WHERE ${pick(["owner > 1", "pets.name != 'Rex'", "id = 1"])}`]]);
joins.push(["explain-a-join", [`EXPLAIN SELECT * ${J}`, `SELECT people.name, pets.name FROM people JOIN pets ON id > owner WHERE people.id ${pick(["< 3", "= 3", "= 4"])}`]]);
joins.push(["a-hash-join", [`EXPLAIN SELECT * ${J}`, `EXPLAIN SELECT * FROM people JOIN pets ON ${pick(["id > owner", "id < owner", "pets.owner = 'x'"])}`, `SELECT people.name, pets.name ${J}`]]);
const LEFT = "FROM people LEFT JOIN pets ON id = owner";
joins.push(["a-left-join", [`SELECT people.name, pets.name ${LEFT} WHERE people.id < 4`, `SELECT people.name ${LEFT} WHERE pets.name != '${pick(["Rex", "Tom", "Kit"])}'`]]);
run(joins, { setup: [".read people.sql", ".read pets.sql"], files: ["people.sql", "pets.sql"] });
try {
  fs.rmSync(root, { recursive: true, force: true });
} catch {}

// This step's lines, then the others folded into one line with a fingerprint; --all prints every line.
const every = process.argv[4] === "--all";
const shown = ([about]) => every || about === "always" || about === step;
if (every) console.log("all lines, printed with --all: never send this print, send the one without --all");
for (const line of said) if (shown(line)) console.log(line[1]);
const other = said.filter((line) => !shown(line)).map(([, text]) => text);
if (other.length) {
  const digest = createHash("sha256").update(other.join("\n"), "utf8").digest("hex").slice(0, 8);
  console.log(`${other.length} more lines (earlier steps' answers and the logs), fingerprint ${digest}: to see them, add --all at the end of the check command`);
}
