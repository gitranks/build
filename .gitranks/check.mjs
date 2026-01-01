// The quiet check: what search answers to files and commands made from the seed.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const step = process.argv[2] ?? "";
let n = 1;
for (const ch of process.argv[3] ?? "1") n = (n * 31 + ch.charCodeAt(0)) % 2147483647;
const pick = (list) => list[(n = (n * 48271) % 2147483647 || 1) % list.length];
const said = []; // each line to print, with its step or "always"
const program = join(process.cwd(), "search.ts");
const folder = fs.mkdtempSync(join(tmpdir(), "search-check-"));
const write = (path, text) => {
  fs.mkdirSync(join(folder, path, ".."), { recursive: true });
  fs.writeFileSync(join(folder, path), text);
};

// One run of search; the answer to a line ~next between two sections starts the next.
const deadline = Date.now() + 20000;
let stopped = false;
function session(sections) {
  if (stopped || !sections.length) return;
  const timeout = Math.min(10000, deadline - Date.now());
  if (timeout < 500) {
    stopped = true;
    return said.push(["always", "the check ran out of time: search took too long to answer"]);
  }
  const input = sections.map(([, commands], i) => (i ? "~next\n" : "") + commands.map((command) => command + "\n").join("")).join("");
  const run = spawnSync(process.execPath, [program], { cwd: folder, input, encoding: "utf8", timeout });
  // NFC, so the sent line can be copied back as it is printed.
  const lines = sections.map(([, commands]) => [`sent: ${commands.join(" | ").normalize("NFC") || "nothing"}`]);
  let at = 0;
  for (const line of (run.stdout ?? "").split("\n")) {
    if (line.includes("~next")) at = Math.min(at + 1, sections.length - 1);
    else if (line.trim()) lines[at].push(line.trimEnd());
  }
  sections.forEach(([about], i) => lines[i].forEach((line) => said.push([about, line])));
  // A crash's line, paths cut to file names.
  const crash = (run.stderr ?? "").split("\n").find((line) => /^[A-Za-z]*Error\b/.test(line));
  if (crash) said.push(["always", `search crashed: ${crash.trim().replace(/(['"])[^'"]*[\\/]([^\\/'"]*)\1/g, "$1$2$1")}`]);
  if (run.status === null) {
    stopped = true;
    said.push(["always", "search did not stop when its input ended, so the check stopped there"]);
  } else if (run.status !== 0) said.push(["always", `search stopped with code ${run.status}`]);
}

// The files to search. notes.txt writes café as e and an accent mark (NFD).
const animal = pick(["fox", "wolf", "bear"]);
const pet = pick(["cat", "hen", "pig"]);
const color = pick(["red", "grey", "brown"]);
const place = pick(["farm", "field", "lake"]);
const trap = { cat: "Each cat is in our catalog.", hen: "Then a hen laid an egg.", pig: "A pigeon sat on a pig." }[pet];
const Pet = pet[0].toUpperCase() + pet.slice(1);
write(`docs/${animal}.txt`, `The ${color} ${animal} hunts at night. A ${animal} can hear a mouse under the snow, and then the ${animal} jumps.\n`);
write(`docs/${place}.txt`, `Life on the ${place} starts early, and the farmer feeds the goats. Last week a ${animal} came to the barn. The dog saw the ${animal} and barked, and the ${animal} ran into the woods. The farmer fixed the fence that same day, and since then no ${animal} has come back to the ${place}, but the dog still watches the woods every night.\n`);
write(`docs/${pet}s.txt`, `${Pet}s sleep for most of the day. Our black ${pet} sat by the window and watched the birds. ${trap}\n`);
write("docs/notes.txt", `Notes: the cafe\u0301 opens at seven. A ${pet} sat on the black mat by the door.\n`);
write("docs/garden.txt", `A small mouse lives in the garden. It runs under the leaves and hides when the ${animal} or the ${pet} comes running.\n`);
write("empty/readme.md", "No text here.\n");

// The next run's sections, one step's commands each.
let sections = [];
const add = (about, commands) => sections.push([about, commands]);
const run = () => {
  session(sections);
  sections = [];
};
add(["what-you-will-build", "save-the-index"], []);
add(["scan-for-a-word", "an-inverted-index"], [`search ${animal}`]);
add("read-a-folder", ["index docs", `index ${pick(["notes", "nowhere", "papers"])}`, "index empty", "index"]);
add("rank-with-bm25", [`search the ${animal}`, "rank tfidf", `search the ${animal}`, `rank ${pick(["best", "idf", "bm"])}`, "rank bm25"]);
add("scan-for-a-word", [`search ${animal}`, `search ${pet}`, `search ${Pet}`, "search"]);
const sentence = pick(["The CAFÉ, the Cafe\u0301 and the café!", "Don't STOP: it's 9AM, Zoë.", "Ünïcödé, ÜNÏCÖDÉ and übung-42"]);
add("split-into-words", [`words ${sentence}`, `search ${pet}`, `search ${Pet}s`, "search café"]);
add("an-inverted-index", ["index docs", `search ${animal}`, `search ${pick(["Mouse", "SNOW", "woods"])}`, `search ${pick(["zebra", "moon", "piano"])}`]);
add("and-or-queries", [`search ${animal} mouse`, `search ${animal} OR ${pet}`, `search ${pet} black OR ${animal} snow`, "search OR"]);
add("rank-by-count", [`search the ${animal}`, `search ${pick(["black", "mouse", "dog"])}`]);
add("rank-by-rarity", [`search the ${animal}`, "rank tf", `search the ${animal}`, `rank ${pick(["best", "bm25", "idf"])}`]);
add("match-a-phrase", ["rank bm25", `search black ${pet}`, `search "black ${pet}"`, `search "${pet} black"`, `search "${color} ${animal}" OR "black mat"`]);
add("show-a-snippet", [`search ${animal}`, `search ${pick(["mouse", "snow", "door"])}`]);
add("skip-stop-words", [`words ${pick(["The cat sat on the mat", "A fox is at the door", "It was the end of it"])}`, "index docs", "search the", `search the ${pet}`]);
add("stem-the-words", [`words ${pick(["Foxes were running", "The puppies hopped", "Classes ended"])}`, `search ${pet}`, "search running"]);
// A restart: the next run reads index.json.
add("save-the-index", [`index ${pick(["docs", "./docs"])}`]);
run();
said.push(["save-the-index", `index.json is there: ${fs.existsSync(join(folder, "index.json")) ? "yes" : "no"}`]);
add("save-the-index", [`search ${animal}`]);
add("measure-the-index", ["stats"]);
const home = pick(["den", "hole", "nest"]);
const thing = pick(["moon", "rain", "wind"]);
fs.appendFileSync(join(folder, `docs/${animal}.txt`), `It rests by day in a ${home}.\n`);
write(`docs/${thing}.txt`, `The ${thing} came back at night.\n`);
add("index-only-changes", ["index docs", `search ${home}`, `search ${thing}`, `search ${animal}`, "index docs"]);
// shelf: docs with one file deleted.
fs.cpSync(join(folder, "docs"), join(folder, "shelf"), { recursive: true });
fs.rmSync(join(folder, `shelf/${pet}s.txt`));
add("notice-deleted-files", ["index shelf", "search window", "stats"]);
add("sorted-words", [`vocab ${pick(["ca", "s", "th"])}`, `vocab ${animal.toUpperCase()}`, "vocab zz"]);
add("search-by-prefix", [`search ${animal.slice(0, 2)}*`, `search ${pick(["mo", "wo", "sn"])}* OR ${thing}`]);
add("complete-as-you-type", ["complete t", "complete", "complete zz"]);
add("edit-distance", [`distance ${pick(["kitten sitting", "flaw lawn", "book back"])}`, `distance ${animal} ${pick(["fix", "bowl", "elf"])}`, "distance one"]);
const typo = { fox: "foks", wolf: "wolv", bear: "beer" }[animal];
add("did-you-mean", [`search ${animal} OR ${typo}`, `search ${typo}`, `search ${pick(["mouce", "gardn", "wods"])}`, `search ${typo} ${pick(["snoww", "nigth"])} than`, "search mousezzz"]);
add("search-with-typos", [`search ${typo}~`, `search ${pick(["gardn", "farmerr", "watchs"])}~`]);
add("fewer-comparisons", [`search ${typo}`, `search ${typo}~`, `search ${home}`]);
// Last, since exit stops search; the run before ends with its input.
add("read-commands", ["help", "", pick(["fly", "hello", "find"]) + " away", "exit", "help"]);
run();
try {
  fs.rmSync(folder, { recursive: true, force: true });
} catch {}

// A crash or hang first, this step's lines, the rest folded. --all prints all.
const every = process.argv[4] === "--all";
const shown = ([about]) => every || about === "always" || about === step || (Array.isArray(about) && about.includes(step));
if (every) console.log("all lines, printed with --all: never send this print, send the one without --all");
said.sort(([a], [b]) => (b === "always") - (a === "always"));
for (const line of said) if (shown(line)) console.log(line[1]);
const other = said.filter((line) => !shown(line)).map(([, text]) => text);
if (other.length) {
  const digest = createHash("sha256").update(other.join("\n"), "utf8").digest("hex").slice(0, 8);
  console.log(`${other.length} more lines (earlier steps' answers and the logs), fingerprint ${digest}: to see them, add --all at the end of the check command`);
}
