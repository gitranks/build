// The quiet check: what tpl prints for pages and data made from the seed. GitRanks compares it with what it expects.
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
const program = join(process.cwd(), "tpl.ts");
const folder = fs.mkdtempSync(join(tmpdir(), "tpl-check-"));

// A line as printed: spaces at its end as dots, a sign that does not show as its code, a long line cut.
function shown(line) {
  const chars = [...line.replace(/[ \t]+$/, (end) => "·".repeat(end.length))];
  const text = chars.map((ch) => (ch < " " ? `<U+${ch.charCodeAt(0).toString(16).toUpperCase().padStart(4, "0")}>` : ch));
  return text.length > 100 ? `${text.slice(0, 90).join("")}... (${text.length} characters)` : text.join("") || "(empty line)";
}

// What the check sent, as many lines as it takes: whole commands, never one cut in two.
function sentLines(lines) {
  if (!lines.join(" | ")) return ["sent: nothing"];
  const out = [];
  for (const line of lines) {
    if (out.length && [...`${out.at(-1)} | ${line}`].length <= 100) out[out.length - 1] += ` | ${line}`;
    else out.push(`sent: ${line}`);
  }
  return out;
}

// One run of tpl with the cases' lines, ~next between two cases. All runs together get 20 seconds.
const deadline = Date.now() + 20000;
let stopped = false;
function run(cases) {
  if (stopped || !cases.length) return;
  const timeout = Math.min(10000, deadline - Date.now());
  if (timeout < 500) {
    stopped = true;
    return said.push(["always", "the check ran out of time: tpl took too long to answer"]);
  }
  const input = cases.map(([, lines]) => lines.map((line) => `${line}\n`).join("")).join("~next\n");
  const r = spawnSync(process.execPath, [program], { cwd: folder, input, encoding: "utf8", timeout, maxBuffer: 1 << 26 });
  const parts = cases.map(([, lines]) => sentLines(lines).map(shown));
  const heads = parts.map((lines) => lines.length);
  let at = 0;
  for (const line of (r.stdout ?? "").replace(/\n$/, "").split("\n")) {
    if (line.includes("~next")) at = Math.min(at + 1, cases.length - 1);
    else parts[at].push(shown(line));
  }
  cases.forEach(([about], i) => {
    const more = parts[i].length > heads[i] + 11 ? parts[i].splice(heads[i] + 10).length : 0;
    for (const line of parts[i]) said.push([about, line]);
    if (more) said.push([about, `and ${more} more lines`]);
  });
  // How tpl ended, in one line: a hang, a crash (paths cut to file names) or an exit code.
  const crash = (r.stderr ?? "").split("\n").find((line) => /^[A-Za-z]*Error\b/.test(line));
  const cut = (line) => line.replace(/(['"])[^'"]*[\\/]([^\\/'"]*)\1/g, "$1$2$1").replace(/(?:[A-Za-z]:)?[\\/]\S*[\\/]([^\\/\s]+)/g, "$1");
  if (r.status === null) said.push(["always", "tpl did not stop when its input ended, so the check stopped there"]);
  else if (crash) said.push(["always", `tpl crashed: ${shown(cut(crash.trim()))}`]);
  else if (r.status !== 0) said.push(["always", `tpl stopped with code ${r.status}`]);
  stopped ||= r.status === null;
}

// The data and the pages, made from the seed.
const page = (name, text) => fs.writeFileSync(join(folder, name), text);
const name = pick(["Ada", "Grace", "Alan"]);
const city = pick(["London", "Paris", "Kyiv"]);
const word = pick(["fox", "owl", "cat"]);
const admin = pick(["true", "false"]);
const price = pick(["0.125", "2.5", "1234.5678", "-0.005"]);
page("d.json", `{"name": "${name}", "city": "${city}", "n": ${pick([3, 12, 40])}, "price": ${price}, "half": 0.125, "whole": 7.0,
 "huge": 1e300, "yes": true, "no": false, "none": null, "zero": 0, "empty": "", "text0": "0", "emptylist": [],
 "emptyobj": {}, "obj": {"a": 1}, "tags": ["${word}", "owl", "bee"], "one": ["${word}"], "two": ["${word}", "owl"],
 "mixed": ["a", 2, true, null],
 "user": {"name": "${name} King", "admin": ${admin}, "address": {"city": "${city}"}},
 "comment": "<script>alert('${word}')</script> & <b>", "title": "x\\" onclick=\\"alert(1)",
 "bio": "<em>${name}</em> & co", "books": [{"title": "Notes"}, {"title": "Letters"}]}\n`);
page("bad.json", '{"name": }\n');
page("list.json", "[1, 2]\n");
page("empty.html", "");
page("open.html", "Hi {{ name\n");
page("opentag.html", "a {% if yes\n");

// The cases of the long run, a step's lines each; in the part, the base's cases make way for compare.
const cases = [["what-you-will-build", []]];
const add = (about, lines) => cases.push([about, lines]);
const lenient = (lines) => ["strict off", ...lines, "strict on"];
page("plain.html", `<h1>${word} & co</h1>\n<p>{ not a name } and < > stay</p>\n`);
page("tok.html", `Hi {{ ${pick(["name", "city"])} }}!{%  if yes  %} ok {{x}}\n`);
page("hello.html", "Hello, {{ name }}! {{name}} lives in {{  city  }}, {{ n }} years.\n");
page("proto.html", "[{{ constructor }}] [{{ toString }}] [{{ keys }}]\n");
page("tagged.html", `a {% ${pick(["shout", "raw", "block"])} %} b\n`);
page("values.html", "{{ price }} | {{ half }} | {{ whole }} | {{ n }} | {{ yes }} | {{ no }} | [{{ none }}] | {{ mixed }} | {{ obj }}\n");
page("huge.html", "{{ huge }}\n");
page("dots.html", "{{ user.name }} of {{ user.address.city }} likes {{ tags.0 }} and {{ tags.2 }}.\n");
page("nodots.html", "[{{ user.nope.x }}] [{{ tags.9 }}] [{{ tags.length }}] [{{ user.constructor }}] [{{ name.0 }}]\n");
page("badname.html", `{{ ${pick(["user..name", "1st", "user.", ""])} }}\n`);
page("typo.html", "Hello, {{ user.nmae }}!\n");
page("null.html", "[{{ none }}]\n");
page("xss.html", "<p>{{ comment }}</p>\n<a title=\"{{ title }}\">{{ name }}</a>\n");
page("filters.html", "{{ name | upper }} {{name|lower}} {{ tags | length }} {{ city | lower | upper }} {{ name | length }}\n");
page("unknown.html", `{{ name | ${pick(["shout", "bold", "trim"])} }}\n`);
page("nofilter.html", "{{ name | }}\n");
const friend = pick(["friend", "guest", "you"]);
page("args.html", `{{ nick | default("${friend}") }} {{ none | default('none') }} {{ empty | default("blank") }} {{ name | default("x") }}\n`);
page("join.html", '{{ tags | join(" / ") }} {{ tags | join }} {{ tags | join(", ") | upper }}\n');
page("skip.html", "{{ nick | upper }}\n");
page("safe.html", "{{ bio | safe }} / {{ bio }} / {{ bio | upper | safe }}\n");
page("tree.html", "Hi {{ name | upper }}!\n{{ tags | join(\", \") }}\n");
page("early.html", `{{ nobody }} and {% ${pick(["shout", "raw", "block"])} %}\n`);
const names = ["yes", "no", "zero", "n", "empty", "text0", "none", "nobody", "emptylist", "tags", "emptyobj", "obj"];
page("if.html", `${names.map((key) => `${key}:{% if ${key} %}T{% else %}F{% endif %}`).join(" ")}\n`);
page("nest.html", "{% if user %}{% if user.admin %}admin{% else %}{{ user.name }}{% endif %}{% endif %}\n");
page("noend.html", `a {% if ${pick(["yes", "no"])} %}b\n`);
page("stray.html", `a {% ${pick(["endif", "else"])} %} b\n`);
page("loop.html", "{% for t in tags %}{{ loop.index }}:{{ t }}{% if loop.first %}(first){% endif %}{% if loop.last %}(last){% endif %} {% endfor %}| {% for t in emptylist %}never{% endfor %}| {{ name }}\n");
page("loops.html", "{% for b in books %}{{ b.title }}: {% for t in tags %}{{ t }} {{ b.title }}; {% endfor %}{% endfor %}\n");
page("leak.html", "{% for t in tags %}{% endfor %}{{ t }}\n");
page("forobj.html", `{% for x in ${pick(["obj", "name", "n"])} %}x{% endfor %}\n`);
page("endfor.html", "a {% endfor %}\n");
page("place.html", `<h1>{{ name }}</h1>\n<p>\u{1F600}${" ".repeat(pick([1, 2, 3]))}{{ city }}{% if yes %}</p>\n`);
page("err.html", `<h1>{{ name }}</h1>\n<p>\u{1F600} {{ name | ${pick(["shout", "loud"])} }}</p>\n`);
page("err2.html", `line one\n${" ".repeat(pick([1, 2, 4]))}{% for x in tags %}{{ x }}\n`);
page("err3.html", "<p>\n  {{ name }} {{ nobody }}\n</p>\n");
page("home.html", '{% include "head.html" %}\n{% for t in tags %}{% include "item.html" %}{% endfor %}\n');
page("head.html", "<h1>{{ name }}</h1>");
page("item.html", "<li>{{ t }}</li>");
page("self.html", `${word}{% include "self.html" %}`);
page("gone.html", `{% include "${pick(["nope.html", "missing.html"])}" %}`);
page("ws.html", "A\n{% for t in one %}\n  {{ t }}\n{% endfor %}\nB\n{%- for t in two %}\n  {{ t }}\n{%- endfor %}\nC\n[ {{- name }} ] [ {{ name -}} ]\n");
add("write-the-code", ["code tree.html", "code empty.html", "code plain.html"]);
page("code2.html", "{% for b in books %}{% for t in two %}{% if loop.first %}{{ b.title }}{% endif %}{% endfor %}{% endfor %}");
page("inc.html", '{% include "item.html" %}');
add("code-for-if-and-for", ["code code2.html", "code inc.html"]);
add("run-the-code", ["mode compile", "render loop.html d.json", "render typo.html d.json", ...["loops", "home", "xss", "args", "if", "ws"].map((p) => `compare ${p}.html d.json`),
  `mode ${pick(["fast", "jit"])}`, "mode walk"]);
page("trick.html", `<p>Hi "+(${pick([6, 7, 8])}*7)+" there</p>\n`);
page("quote.html", 'He said "hi" \\o/ in C:\\new\n');
add("quote-the-text", ["code trick.html", "mode compile", "render trick.html", "render quote.html", "compare quote.html", "mode walk"]);
add("count-the-work", ["count loop.html d.json", "count home.html d.json", "count tree.html d.json"]);

// exit stops tpl, so its case runs alone; the long run ends with its input.
run([["read-commands", ["help", "", `${pick(["fly", "hello", "dance"])} away`, "exit", "help"]]]);
run(cases);
try {
  fs.rmSync(folder, { recursive: true, force: true });
} catch {}

// A crash or hang first, this step's lines, the rest folded into a line with a fingerprint. --all prints all.
const every = process.argv[4] === "--all";
const show = ([about]) => every || about === "always" || about === step;
if (every) console.log("all lines, printed with --all: never send this print, send the one without --all");
said.sort(([a], [b]) => (b === "always") - (a === "always"));
for (const line of said) if (show(line)) console.log(line[1]);
const other = said.filter((line) => !show(line)).map(([, text]) => text);
if (other.length) {
  const digest = createHash("sha256").update(other.join("\n"), "utf8").digest("hex").slice(0, 8);
  console.log(`${other.length} more lines (earlier steps' answers and the logs), fingerprint ${digest}: to see them, add --all at the end of the check command`);
}
