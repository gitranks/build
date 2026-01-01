# The quiet check: what tpl prints for pages and data made from the seed.
import hashlib
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time

sys.stdout.reconfigure(encoding="utf-8", newline="\n")
step = sys.argv[1] if len(sys.argv) > 1 else ""
n = 1
for ch in sys.argv[2] if len(sys.argv) > 2 else "1":
    n = (n * 31 + ord(ch)) % 2147483647


def pick(options):
    global n
    n = (n * 48271) % 2147483647 or 1
    return options[n % len(options)]


said = []  # each line to print, with its step or "always"
program = os.path.join(os.getcwd(), "tpl.py")
folder = tempfile.mkdtemp(prefix="tpl-check-")


# A line as printed: spaces at its end as dots, a sign that does not show as its code, a long line cut.
def shown(line):
    line = re.sub(r"[ \t]+$", lambda m: "·" * len(m[0]), line)
    text = [f"<U+{ord(ch):04X}>" if ord(ch) < 32 else ch for ch in line]
    return f"{''.join(text[:90])}... ({len(text)} characters)" if len(text) > 100 else "".join(text) or "(empty line)"


# What the check sent, as many lines as it takes: whole commands, never one cut in two.
def sent_lines(lines):
    if not " | ".join(lines):
        return ["sent: nothing"]
    out = []
    for line in lines:
        if out and len(f"{out[-1]} | {line}") <= 100:
            out[-1] += f" | {line}"
        else:
            out.append(f"sent: {line}")
    return out


# One run of tpl with the cases' lines, ~next between two cases. All runs together get 20 seconds.
deadline = time.monotonic() + 20
stopped = False


def run(cases):
    global stopped
    if stopped or not cases:
        return
    timeout = min(10, deadline - time.monotonic())
    if timeout < 0.5:
        stopped = True
        said.append(("always", "the check ran out of time: tpl took too long to answer"))
        return
    sent = "~next\n".join("".join(line + "\n" for line in lines) for _, lines in cases).encode()
    env = {**os.environ, "PYTHONIOENCODING": "utf-8"}
    # Files, not pipes: a program tpl left running can not keep the check waiting.
    with tempfile.TemporaryFile() as out, tempfile.TemporaryFile() as err:
        try:
            code = subprocess.run([sys.executable, program], cwd=folder, input=sent, stdout=out, stderr=err, timeout=timeout, env=env).returncode
        except subprocess.TimeoutExpired:
            code = None
        out.seek(0)
        err.seek(0)
        stdout, stderr = out.read(1 << 20).decode("utf-8", "replace"), err.read(1 << 20).decode("utf-8", "replace")
    parts = [[shown(line) for line in sent_lines(lines)] for _, lines in cases]
    heads = [len(lines) for lines in parts]
    at = 0
    for line in re.sub(r"\n\Z", "", stdout).split("\n"):
        if "~next" in line:
            at = min(at + 1, len(cases) - 1)
        else:
            parts[at].append(shown(line))
    for (about, _), lines, head in zip(cases, parts, heads):
        more = len(lines) - head - 10 if len(lines) > head + 11 else 0
        said.extend((about, line) for line in lines[: len(lines) - more])
        if more:
            said.append((about, f"and {more} more lines"))
    # How tpl ended, in one line: a hang, a crash (paths cut to file names) or an exit code.
    crash = [line for line in stderr.splitlines() if re.match(r"[A-Za-z]*Error\b", line)]
    if code is None:
        said.append(("always", "tpl did not stop when its input ended, so the check stopped there"))
        stopped = True
    elif crash:
        line = re.sub(r"""(['"])[^'"]*[\\/]([^\\/'"]*)\1""", r"\1\2\1", crash[-1].strip())
        said.append(("always", "tpl crashed: " + shown(re.sub(r"(?:[A-Za-z]:)?[\\/]\S*[\\/]([^\\/\s]+)", r"\1", line))))
    elif code != 0:
        said.append(("always", f"tpl stopped with code {code}"))


# The data and the pages, made from the seed.
def page(name, text):
    with open(os.path.join(folder, name), "w", encoding="utf-8", newline="") as f:
        f.write(text)


name = pick(["Ada", "Grace", "Alan"])
city = pick(["London", "Paris", "Kyiv"])
word = pick(["fox", "owl", "cat"])
admin = pick(["true", "false"])
price = pick(["0.125", "2.5", "1234.5678", "-0.005"])
page("d.json", f"""{{"name": "{name}", "city": "{city}", "n": {pick([3, 12, 40])}, "price": {price}, "half": 0.125, "whole": 7.0,
 "huge": 1e300, "yes": true, "no": false, "none": null, "zero": 0, "empty": "", "text0": "0", "emptylist": [],
 "emptyobj": {{}}, "obj": {{"a": 1}}, "tags": ["{word}", "owl", "bee"], "one": ["{word}"], "two": ["{word}", "owl"],
 "mixed": ["a", 2, true, null],
 "user": {{"name": "{name} King", "admin": {admin}, "address": {{"city": "{city}"}}}},
 "comment": "<script>alert('{word}')</script> & <b>", "title": "x\\" onclick=\\"alert(1)",
 "bio": "<em>{name}</em> & co", "books": [{{"title": "Notes"}}, {{"title": "Letters"}}]}}\n""")
page("bad.json", '{"name": }\n')
page("list.json", "[1, 2]\n")
page("empty.html", "")
page("open.html", "Hi {{ name\n")
page("opentag.html", "a {% if yes\n")

# The cases of the long run, a step's lines each; in the part, the base's cases make way for compare.
cases = [("what-you-will-build", [])]


def add(about, lines):
    cases.append((about, lines))


def lenient(lines):
    return ["strict off", *lines, "strict on"]


page("plain.html", f"<h1>{word} & co</h1>\n<p>{{ not a name }} and < > stay</p>\n")
add("render-a-page", ["render plain.html", f"render {pick(['gone', 'nope'])}.html", "render"])
add("read-the-data", ["render plain.html", "render plain.html d.json", "render plain.html bad.json", "render plain.html list.json", f"render plain.html {pick(['no', 'none'])}.json"])
page("tok.html", f"Hi {{{{ {pick(['name', 'city'])} }}}}!{{%  if yes  %}} ok {{{{x}}}}\n")
add("split-into-tokens", ["tokens tok.html", f"tokens {pick(['open', 'opentag'])}.html", "tokens"])
page("hello.html", "Hello, {{ name }}! {{name}} lives in {{  city  }}, {{ n }} years.\n")
page("proto.html", "[{{ constructor }}] [{{ toString }}] [{{ keys }}]\n")
page("tagged.html", f"a {{% {pick(['shout', 'raw', 'block'])} %}} b\n")
add("fill-in-a-name", lenient(["render hello.html d.json", "render hello.html", "render proto.html d.json", "render tagged.html d.json"]))
page("values.html", "{{ price }} | {{ half }} | {{ whole }} | {{ n }} | {{ yes }} | {{ no }} | [{{ none }}] | {{ mixed }} | {{ obj }}\n")
page("huge.html", "{{ huge }}\n")
add("print-every-value", ["render values.html d.json", "render huge.html d.json"])
page("dots.html", "{{ user.name }} of {{ user.address.city }} likes {{ tags.0 }} and {{ tags.2 }}.\n")
page("nodots.html", "[{{ user.nope.x }}] [{{ tags.9 }}] [{{ tags.length }}] [{{ user.constructor }}] [{{ name.0 }}]\n")
page("badname.html", f"{{{{ {pick(['user..name', '1st', 'user.', ''])} }}}}\n")
add("follow-dotted-names", lenient(["render dots.html d.json", "render nodots.html d.json", "render badname.html d.json"]))
page("typo.html", "Hello, {{ user.nmae }}!\n")
page("null.html", "[{{ none }}]\n")
add("missing-names", ["render typo.html d.json", "render null.html d.json", "strict off", "render typo.html d.json",
    f"strict {pick(['maybe', 'yes', '0'])}", "render typo.html d.json", "strict on", "render typo.html d.json"])
page("xss.html", '<p>{{ comment }}</p>\n<a title="{{ title }}">{{ name }}</a>\n')
add("escape-html", ["render xss.html d.json", "render safe.html d.json"])
page("filters.html", "{{ name | upper }} {{name|lower}} {{ tags | length }} {{ city | lower | upper }} {{ name | length }}\n")
page("unknown.html", f"{{{{ name | {pick(['shout', 'bold', 'trim'])} }}}}\n")
page("nofilter.html", "{{ name | }}\n")
add("filters", ["render filters.html d.json", "render unknown.html d.json", "render nofilter.html d.json"])
friend = pick(["friend", "guest", "you"])
page("args.html", f"""{{{{ nick | default("{friend}") }}}} {{{{ none | default('none') }}}} {{{{ empty | default("blank") }}}} {{{{ name | default("x") }}}}\n""")
page("join.html", '{{ tags | join(" / ") }} {{ tags | join }} {{ tags | join(", ") | upper }}\n')
page("skip.html", "{{ nick | upper }}\n")
add("filter-arguments", ["render args.html d.json", "render join.html d.json", "render skip.html d.json"])
page("safe.html", "{{ bio | safe }} / {{ bio }} / {{ bio | upper | safe }}\n")
page("tree.html", 'Hi {{ name | upper }}!\n{{ tags | join(", ") }}\n')
page("early.html", f"{{{{ nobody }}}} and {{% {pick(['shout', 'raw', 'block'])} %}}\n")
add("a-tree-of-nodes", ["render tree.html d.json", "render early.html d.json", "render empty.html"])
add("print-the-tree", ["tree tree.html", "tree empty.html", "tree tagged.html", "tree opentag.html"])
names = ["yes", "no", "zero", "n", "empty", "text0", "none", "nobody", "emptylist", "tags", "emptyobj", "obj"]
page("if.html", " ".join(f"{key}:{{% if {key} %}}T{{% else %}}F{{% endif %}}" for key in names) + "\n")
page("nest.html", "{% if user %}{% if user.admin %}admin{% else %}{{ user.name }}{% endif %}{% endif %}\n")
page("noend.html", f"a {{% if {pick(['yes', 'no'])} %}}b\n")
page("stray.html", f"a {{% {pick(['endif', 'else'])} %}} b\n")
add("if-and-else", ["render if.html d.json", "render nest.html d.json", "tree nest.html", "render noend.html d.json", "render stray.html d.json"])
page("loop.html", "{% for t in tags %}{{ loop.index }}:{{ t }}{% if loop.first %}(first){% endif %}{% if loop.last %}(last){% endif %} {% endfor %}| {% for t in emptylist %}never{% endfor %}| {{ name }}\n")
page("loops.html", "{% for b in books %}{{ b.title }}: {% for t in tags %}{{ t }} {{ b.title }}; {% endfor %}{% endfor %}\n")
page("leak.html", "{% for t in tags %}{% endfor %}{{ t }}\n")
page("forobj.html", f"{{% for x in {pick(['obj', 'name', 'n'])} %}}x{{% endfor %}}\n")
page("endfor.html", "a {% endfor %}\n")
add("loop-over-a-list", ["render loop.html d.json", "render loops.html d.json", "render leak.html d.json", "render forobj.html d.json",
    "render endfor.html d.json"])
page("place.html", "<h1>{{ name }}</h1>\n<p>\U0001F600" + " " * pick([1, 2, 3]) + "{{ city }}{% if yes %}</p>\n")
add("remember-the-place", ["tokens place.html"])
page("err.html", f"<h1>{{{{ name }}}}</h1>\n<p>\U0001F600 {{{{ name | {pick(['shout', 'loud'])} }}}}</p>\n")
page("err2.html", "line one\n" + " " * pick([1, 2, 4]) + "{% for x in tags %}{{ x }}\n")
page("err3.html", "<p>\n  {{ name }} {{ nobody }}\n</p>\n")
add("point-at-the-error", ["render err.html d.json", "render err2.html d.json", "render err3.html d.json"])
page("home.html", '{% include "head.html" %}\n{% for t in tags %}{% include "item.html" %}{% endfor %}\n')
page("head.html", "<h1>{{ name }}</h1>")
page("item.html", "<li>{{ t }}</li>")
page("self.html", f'{word}{{% include "self.html" %}}')
page("gone.html", f'{{% include "{pick(["nope.html", "missing.html"])}" %}}')
add("include-a-page", ["render home.html d.json", "tree home.html", "render self.html d.json", "render gone.html d.json"])
page("ws.html", "A\n{% for t in one %}\n  {{ t }}\n{% endfor %}\nB\n{%- for t in two %}\n  {{ t }}\n{%- endfor %}\nC\n[ {{- name }} ] [ {{ name -}} ]\n")
add("control-whitespace", ["render ws.html d.json"])

# exit stops tpl, so its case runs alone; the long run ends with its input.
run([("read-commands", ["help", "", pick(["fly", "hello", "dance"]) + " away", "exit", "help"])])
run(cases)
shutil.rmtree(folder, ignore_errors=True)

# A crash or hang first, this step's lines, the rest folded with a fingerprint. --all prints all.
every = sys.argv[3:4] == ["--all"]
said.sort(key=lambda line: line[0] != "always")
shown_lines = [text for about, text in said if every or about in ("always", step)]
other = [text for about, text in said if not (every or about in ("always", step))]
if every:
    print("all lines, printed with --all: never send this print, send the one without --all")
for text in shown_lines:
    print(text)
if other:
    digest = hashlib.sha256("\n".join(other).encode()).hexdigest()[:8]
    print(f"{len(other)} more lines (earlier steps' answers and the logs), fingerprint {digest}: to see them, add --all at the end of the check command")
