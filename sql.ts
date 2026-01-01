// sql: a small SQL database, written from nothing, with no library.
// You type a statement, such as SELECT * FROM people, and it answers. Start it with: node sql.ts
import * as fs from "node:fs";
import { createInterface } from "node:readline";

// What sql knows, as .help shows it.
const HELP = [
  "CREATE TABLE t (a INT, b TEXT)",
  "INSERT INTO t VALUES (1, 'x')",
  "SELECT a, COUNT(*), SUM(a), MIN(a), MAX(a) FROM t",
  "  ... WHERE a > 1 AND b != 'x' OR a = 7",
  "  ... GROUP BY b HAVING COUNT(*) > 1",
  "  ... ORDER BY a DESC LIMIT 5",
  "UPDATE t SET b = 'z' WHERE ...",
  "DELETE FROM t WHERE ...",
  "CREATE INDEX ON t (a)",
  "EXPLAIN SELECT ...",
  "CHECKPOINT",
  "BEGIN, COMMIT, ROLLBACK",
  ".tokens <statement>  .help  .exit",
  ".read people.sql",
];

type Value = number | string | null; // a number, a text, or NULL: no value at all
type Row = Map<string, Value>; // a row as a query sees it: each column's name and its value
type Table = {
  columns: string[];
  types: string[];
  rows: Map<number, Value[]>; // each row's id and its values
  next: number; // the id the next row gets
  indexes: Map<string, Map<Value, Set<number>>>; // for an indexed column: each value and the ids of its rows
};
let tables = new Map<string, Table>();

// An error in what was typed: sql says it and goes on. Any other error is a bug, and it stops sql.
class SqlError extends Error {}
function fail(message: string): never {
  throw new SqlError(message);
}
const count = (n: number, what: string) => (n === 0 ? `no ${what}s` : n === 1 ? `1 ${what}` : `${n} ${what}s`);
const show = (v: Value) => (v === null ? "NULL" : typeof v === "string" ? `'${v}'` : String(v));

// The tokenizer cuts a statement into numbers, 'texts', words and symbols.
type Token = { kind: string; value: Value };
function tokenize(sql: string): Token[] {
  const tokens: Token[] = [];
  for (const m of sql.matchAll(/(-?[0-9]+)|'((?:[^']|'')*)'|([A-Za-z_][A-Za-z0-9_.]*)|(<=|>=|!=|[=<>(),*;])|(\S)/g)) {
    if (m[1] && !Number.isSafeInteger(Number(m[1]))) fail(`the number at character ${m.index + 1} is too big`);
    if (m[1]) tokens.push({ kind: "number", value: Number(m[1]) });
    else if (m[2] !== undefined) tokens.push({ kind: "text", value: m[2].replaceAll("''", "'") });
    else if (m[3]) tokens.push({ kind: "word", value: m[3].toLowerCase() });
    else if (m[4]) tokens.push({ kind: "symbol", value: m[4] });
    else if (m[5] === "'") fail(`the text at character ${m.index + 1} has no closing '`);
    else fail(`unexpected character ${m[5]} at character ${m.index + 1}`);
  }
  return tokens;
}
const shown = (t?: Token) => (!t ? "the end" : t.kind === "text" ? show(t.value) : String(t.value));

// The parser reads the tokens from left to right. at is the next one.
let tokens: Token[] = [];
let at = 0;
// take and token step past the next token when it is what they want, and give its value.
function take(...words: string[]): string | undefined {
  const t = tokens[at];
  if (t && (t.kind === "word" || t.kind === "symbol") && words.includes(t.value as string)) return tokens[at++].value as string;
}
function expect(word: string): void {
  if (!take(word)) fail(`expected ${word.toUpperCase()} but found ${shown(tokens[at])}`);
}
function token(kinds: string[], what: string): Value {
  if (!kinds.includes(tokens[at]?.kind)) fail(`expected ${what} but found ${shown(tokens[at])}`);
  return tokens[at++].value;
}
const name = () => token(["word"], "a name") as string;
const literal = () => token(["number", "text"], "a value, such as 7 or 'Ada',");
function done(): void {
  take(";");
  if (at < tokens.length) fail(`unexpected ${shown(tokens[at])} after the statement`);
}
function table(name: string): Table {
  return tables.get(name) ?? fail(`no such table: ${name}`);
}
function column(t: Table, name: string): number {
  const i = t.columns.indexOf(name);
  return i >= 0 ? i : fail(`no such column: ${name}`);
}

// A condition is a tree: ["or", a, b], ["and", a, b], or ["<", left, right] of columns and values.
type Expr = any[];
function or(): Expr {
  let e = and();
  while (take("or")) e = ["or", e, and()];
  return e;
}
function and(): Expr {
  let e = compare();
  while (take("and")) e = ["and", e, compare()];
  return e;
}
function compare(): Expr {
  const left = operand();
  const op = take("=", "!=", "<", "<=", ">", ">=") ?? fail(`expected =, !=, <, <=, > or >= but found ${shown(tokens[at])}`);
  return [op, left, operand()];
}
function operand(): Expr {
  return tokens[at]?.kind === "word" ? ["column", item().label] : ["value", literal()];
}
function lookup(row: Row, name: string): Value {
  return row.has(name) ? (row.get(name) as Value) : fail(`no such column: ${name}`);
}
function truth(e: Expr, row: Row): boolean {
  const [op, a, b] = e;
  if (op === "and") return truth(a, row) && truth(b, row);
  if (op === "or") return truth(a, row) || truth(b, row);
  const x = a[0] === "column" ? lookup(row, a[1]) : a[1];
  const y = b[0] === "column" ? lookup(row, b[1]) : b[1];
  if (typeof x !== typeof y) fail(`can not compare ${show(x)} with ${show(y)}`);
  return op === "=" ? x === y : op === "!=" ? x !== y : op === "<" ? x < y : op === "<=" ? x <= y : op === ">" ? x > y : x >= y;
}
// Whether x sorts before y (-1), with it (0) or after it (1). NULL sorts first.
const order = (x: Value, y: Value) => (x === y ? 0 : x === null || (y !== null && x < y) ? -1 : 1);
function rowOf(t: Table, values: Value[]): Row {
  return new Map(t.columns.map((name, i) => [name, values[i]]));
}
function check(t: Table, i: number, v: Value): void {
  const type = typeof v === "number" ? "INT" : "TEXT";
  if (type !== t.types[i]) fail(`column ${t.columns[i]} is ${t.types[i]}, but ${show(v)} is ${type}`);
}

// Every change is a record, such as ["insert", "people", 1, [1, "Ada"]], made by apply.
function apply([op, name, a, b]: any[]): void {
  if (op === "create") {
    if (!tables.has(name)) tables.set(name, { columns: a, types: b, rows: new Map(), next: 1, indexes: new Map() });
    return;
  }
  const t = table(name);
  if (op === "index") t.indexes.set(a, new Map()); // a new index starts with every row the table has
  if (op === "index") return t.rows.forEach((_, id) => index(t, id, true));
  index(t, a, false);
  if (op === "delete") t.rows.delete(a);
  else t.rows.set(a, b);
  t.next = Math.max(t.next, a + 1);
  index(t, a, true);
}
// Take a row out of each index of its table, or put it in.
function index(t: Table, id: number, put: boolean): void {
  for (const [name, index] of t.rows.has(id) ? t.indexes : []) {
    const v = t.rows.get(id)![t.columns.indexOf(name)];
    const ids = index.get(v) ?? index.set(v, new Set()).get(v)!;
    if (put) ids.add(id);
    else ids.delete(id);
  }
}

// The log: each change goes to the end of data.wal before sql answers.
let pending: any[][] = []; // the changes not yet in the log
let saved: Map<string, Table> | undefined; // the tables as they were at BEGIN, while a transaction is open
function write(change: any[]): void {
  apply(change);
  pending.push(change);
}
function save(file: string, records: any[][], flag: string): void {
  const fd = fs.openSync(file, flag);
  fs.writeSync(fd, records.map((record) => JSON.stringify(record) + "\n").join(""));
  fs.fsyncSync(fd); // wait until the disk has it
  fs.closeSync(fd);
}
function commit(): void {
  if (pending.length) save("data.wal", [...pending, ["commit"]], "a");
  pending = [];
}
// Read a log back: apply each transaction that reached its commit record, and no other.
function replay(file: string): void {
  if (!fs.existsSync(file)) return;
  const log = fs.readFileSync(file);
  let start = 0;
  let good = 0; // where the last commit record ends
  let changes: any[][] = [];
  for (let end = log.indexOf("\n"); end >= 0; end = log.indexOf("\n", start)) {
    const record = JSON.parse(log.toString("utf8", start, end));
    start = end + 1;
    if (record[0] !== "commit") changes.push(record);
    else {
      changes.forEach(apply);
      changes = [];
      good = start;
    }
  }
  if (good === log.length) return;
  fs.truncateSync(file, good); // cut off what never committed
  console.log(`sql: dropped a transaction that never committed, from ${file}`);
}
// Write every table to data.db, then empty the log: data.db holds its changes.
function checkpoint(): string {
  if (saved) fail("COMMIT or ROLLBACK first");
  const records: any[][] = [];
  for (const [name, t] of tables) {
    records.push(["create", name, t.columns, t.types]);
    for (const [id, values] of t.rows) records.push(["insert", name, id, values]);
    for (const column of t.indexes.keys()) records.push(["index", name, column]);
  }
  save("data.db.new", [...records, ["commit"]], "w");
  fs.renameSync("data.db.new", "data.db"); // a rename is all or nothing, even in a crash
  save("data.wal", [], "w");
  return `wrote ${count(records.length, "record")} to data.db, and emptied data.wal`;
}

function createTable(): string {
  const n = name();
  const columns: string[] = [];
  const types: string[] = [];
  expect("(");
  do {
    columns.push(name());
    types.push(name().toUpperCase());
    if (!["INT", "TEXT"].includes(types.at(-1)!)) fail(`unknown type ${types.at(-1)}: use INT or TEXT`);
  } while (take(","));
  expect(")");
  done();
  if (tables.has(n)) fail(`table ${n} already exists`);
  write(["create", n, columns, types]);
  return `created table ${n} with ${count(columns.length, "column")}`;
}
function insert(): string {
  expect("into");
  const n = name();
  const t = table(n);
  const rows: Value[][] = [];
  expect("values");
  do {
    const values: Value[] = [];
    expect("(");
    do values.push(literal()); while (take(","));
    expect(")");
    if (values.length !== t.columns.length) fail(`${n} has ${count(t.columns.length, "column")}, but a row has ${count(values.length, "value")}`);
    values.forEach((v, i) => check(t, i, v));
    rows.push(values);
  } while (take(","));
  done();
  for (const values of rows) write(["insert", n, t.next, values]);
  return `inserted ${count(rows.length, "row")}`;
}
// The ids of the rows that match the WHERE, in the table's order.
function matching(t: Table, where?: Expr): number[] {
  return [...t.rows].filter(([, values]) => !where || truth(where, rowOf(t, values))).map(([id]) => id);
}
function update(): string {
  const n = name();
  const t = table(n);
  const sets = new Map<number, Value>();
  expect("set");
  do {
    const i = column(t, name());
    expect("=");
    sets.set(i, literal());
    check(t, i, sets.get(i)!);
  } while (take(","));
  const where = take("where") ? or() : undefined;
  done();
  const ids = matching(t, where);
  for (const id of ids) write(["update", n, id, t.rows.get(id)!.map((v, i) => (sets.has(i) ? sets.get(i)! : v))]);
  return `updated ${count(ids.length, "row")}`;
}
function remove(): string {
  expect("from");
  const n = name();
  const t = table(n);
  const where = take("where") ? or() : undefined;
  done();
  const ids = matching(t, where);
  for (const id of ids) write(["delete", n, id]);
  return `deleted ${count(ids.length, "row")}`;
}
function createIndex(): string {
  expect("on");
  const n = name();
  expect("(");
  const c = name();
  expect(")");
  done();
  column(table(n), c);
  write(["index", n, c]);
  return `created an index on ${n} (${c})`;
}

// A SELECT, read into its parts.
type Item = { label: string; column: string; agg?: string }; // a column, or COUNT, SUM, MIN or MAX of a column
type Query = {
  items: Item[];
  from: string;
  where?: Expr;
  group: string[];
  having?: Expr;
  order: [string, boolean][]; // each column to sort by, and whether it is DESC
  limit?: number;
};
function query(): Query {
  const items: Item[] = [];
  if (!take("*")) do items.push(item()); while (take(","));
  expect("from");
  const q: Query = { items, from: name(), group: [], order: [] };
  if (take("where")) q.where = or();
  if (take("group")) {
    expect("by");
    do q.group.push(name()); while (take(","));
  }
  if (take("having")) q.having = or();
  if (take("order")) {
    expect("by");
    do q.order.push([item().label, take("desc", "asc") === "desc"]); while (take(","));
  }
  if (take("limit")) {
    const n = literal();
    q.limit = typeof n === "number" && n >= 0 ? n : fail(`LIMIT needs a whole number, not ${show(n)}`);
  }
  done();
  return q;
}
function item(): Item {
  const word = name();
  if (!["count", "sum", "min", "max"].includes(word) || !take("(")) return { label: word, column: word };
  const column = take("*") ?? name();
  expect(")");
  if (column === "*" && word !== "count") fail(`${word.toUpperCase()} needs a column, not *`);
  return { label: `${word}(${column})`, column, agg: word };
}
// The plan: which rows to read. An index gives them when WHERE asks for one value of its column.
function plan(q: Query): { how: string; ids: number[] } {
  const t = table(q.from);
  const use = q.where && usable(q.where, t);
  if (!use) return { how: `SCAN ${q.from}`, ids: [...t.rows.keys()] };
  const ids = [...(t.indexes.get(use[0])!.get(use[1]) ?? [])].toSorted((a, b) => a - b);
  return { how: `SEARCH ${q.from} USING INDEX ON ${use[0]} (${use[0]} = ${show(use[1])})`, ids };
}
// An indexed column = a value of its type, at the top of WHERE or inside an AND.
function usable(e: Expr, t: Table): [string, Value] | undefined {
  if (e[0] === "and") return usable(e[1], t) ?? usable(e[2], t);
  if (e[0] !== "=" || e[1][0] !== "column" || e[2][0] !== "value" || !t.indexes.has(e[1][1])) return;
  if ((typeof e[2][1] === "number") === (t.types[t.columns.indexOf(e[1][1])] === "INT")) return [e[1][1], e[2][1]]; // else WHERE says why
}
function select(q: Query): string {
  const t = table(q.from);
  let rows = plan(q).ids.map((id) => rowOf(t, t.rows.get(id)!));
  if (q.where) rows = rows.filter((row) => truth(q.where, row));
  if (q.group.length || q.items.some((item) => item.agg)) rows = group(q, rows);
  if (q.having) rows = rows.filter((row) => truth(q.having, row));
  for (const [key] of q.order) if (rows.length) lookup(rows[0], key); // a column that is not there is an error
  // Sort by the first column; where two rows are equal there, by the next, and on.
  rows.sort((a, b) => {
    for (const [key, desc] of q.order) if (order(lookup(a, key), lookup(b, key))) return order(lookup(a, key), lookup(b, key)) * (desc ? -1 : 1);
    return 0;
  });
  if (q.limit !== undefined) rows = rows.slice(0, q.limit);
  let labels = t.columns;
  if (q.items.length) labels = q.items.map((item) => item.label);
  return grid(labels, rows.map((row) => labels.map((label) => lookup(row, label))));
}
// Put the rows in groups, one for each value of the GROUP BY columns, and give back one row for each group.
function group(q: Query, rows: Row[]): Row[] {
  const groups = new Map<string, Row[]>();
  if (!q.group.length) groups.set("[]", []); // with no GROUP BY, all the rows are one group, even with no rows
  for (const row of rows) {
    const key = JSON.stringify(q.group.map((name) => lookup(row, name)));
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(row);
  }
  return [...groups.values()].map((members) => {
    const out: Row = new Map(q.group.map((name) => [name, lookup(members[0], name)]));
    for (const { label, column, agg } of q.items) {
      if (!agg && !q.group.includes(column)) fail(`${column} must be in GROUP BY, or inside COUNT, SUM, MIN or MAX`);
      if (agg) out.set(label, aggregate(agg, column, members));
    }
    return out;
  });
}
function aggregate(agg: string, column: string, rows: Row[]): Value {
  if (agg === "count") return rows.length;
  const values = rows.map((row) => lookup(row, column));
  if (agg === "sum" && typeof values[0] === "string") fail(`SUM needs an INT column, and ${column} is TEXT`);
  if (!values.length) return null;
  if (agg === "sum") {
    const total = Number(values.reduce((a: bigint, b) => a + BigInt(b as number), 0n)); // exact, however big
    return Number.isSafeInteger(total) ? total : fail("the sum is too big");
  }
  return values.reduce((a, b) => (order(b, a) === (agg === "min" ? -1 : 1) ? b : a));
}
// The rows as a plain text table, each column as wide as its widest value.
function grid(labels: string[], rows: Value[][]): string {
  const cells = [labels, ...rows.map((row) => row.map((v) => (typeof v === "string" ? v : show(v))))];
  const widths = labels.map((_, i) => Math.max(...cells.map((row) => row[i].length)));
  const lines = cells.map((row) => row.map((cell, i) => cell.padEnd(widths[i])).join(" | ").trimEnd());
  lines.splice(1, 0, widths.map((width) => "-".repeat(width)).join("-+-"));
  return [...lines, `(${count(rows.length, "row")})`].join("\n");
}

// Run one statement, and give back the answer.
function run(sql: string): string {
  tokens = tokenize(sql);
  at = 0;
  const answer = statement();
  if (!saved) commit(); // outside a transaction, each statement commits on its own
  return answer;
}
function statement(): string {
  if (take("create")) return take("index") ? createIndex() : (expect("table"), createTable());
  if (take("insert")) return insert();
  if (take("select")) return select(query());
  if (take("explain")) {
    expect("select");
    const { how, ids } = plan(query());
    return `${how}: reads ${count(ids.length, "row")}`;
  }
  if (take("update")) return update();
  if (take("delete")) return remove();
  const word = take("begin", "commit", "rollback", "checkpoint") ?? fail(`unknown statement ${shown(tokens[at])}`);
  done();
  if (word === "checkpoint") return checkpoint();
  if (word === "begin") {
    if (saved) fail("a transaction is open already");
    saved = structuredClone(tables);
    return "began a transaction";
  }
  if (!saved) fail(`no transaction is open`);
  if (word === "rollback") [tables, pending] = [saved, []];
  saved = undefined;
  return word === "commit" ? "committed" : "rolled back";
}
// A line that starts with a dot is a command for sql itself.
function command(line: string): string {
  if (line === ".help") return HELP.join("\n");
  if (line.startsWith(".tokens ")) return tokenize(line.slice(8)).map((t) => `${t.kind} ${shown(t)}`).join(" | ");
  const file = line.slice(6);
  if (line.startsWith(".read ") && !fs.existsSync(file)) fail(`no such file: ${file}`);
  if (line.startsWith(".read ")) return fs.readFileSync(file, "utf8").split("\n").filter((each) => each.trim()).map(run).join("\n");
  fail(`unknown command ${line.split(" ")[0]}`);
}

replay("data.db");
replay("data.wal");
console.log(`sql: ready, ${count(tables.size, "table")}. Type .help for the commands.`);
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
