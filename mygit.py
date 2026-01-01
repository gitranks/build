# mygit: a version control system like Git, written from nothing, with no library.
# Run it in a folder: python mygit.py <command>
import hashlib
import os
import re
import sys
import time
import zlib

command, args = (sys.argv[1:2] or [""])[0], sys.argv[2:]
DIR = ".mygit"


# Stop with a message and exit code 1, as git does.
def die(message):
    sys.exit(f"fatal: {message}")


# Write a file whole or not at all: into a .lock file, then a rename puts it in place.
def save(file, data):
    try:
        fd = os.open(f"{file}.lock", os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, "O_BINARY", 0))
    except FileExistsError:
        die(f"{file}.lock exists: is another mygit running? If not, delete it")
    os.write(fd, data if isinstance(data, bytes) else data.encode())
    os.close(fd)
    os.replace(f"{file}.lock", file)


# An object is its type, its size, a zero byte and its content. Its id is the SHA-1 of those bytes.
def hash_object(kind, content, write):
    data = f"{kind} {len(content)}\0".encode() + content
    oid = hashlib.sha1(data).hexdigest()
    folder = f"{DIR}/objects/{oid[:2]}"
    if write and not os.path.exists(f"{folder}/{oid[2:]}"):
        os.makedirs(folder, exist_ok=True)
        save(f"{folder}/{oid[2:]}", zlib.compress(data))
    return oid


# Read an object: unzip it and split the header from the content.
def read_object(oid):
    with open(f"{DIR}/objects/{oid[:2]}/{oid[2:]}", "rb") as file:
        data = zlib.decompress(file.read())
    return data[: data.index(b" ")].decode(), data[data.index(b"\0") + 1 :]


# HEAD names the branch you are on. A branch is a file that holds the id of its newest commit.
def branch():
    with open(f"{DIR}/HEAD") as file:
        return file.read().strip()[16:]


def tip(name):
    file = f"{DIR}/refs/heads/{name}"
    if not re.fullmatch(r"\w[\w.-]*", name, re.ASCII) or not os.path.exists(file):
        return None
    with open(file) as f:
        return f.read().strip()


# A name for an object: HEAD, a branch, its id, or the first 4 or more characters of it.
def resolve(name):
    oid = tip(branch() if name == "HEAD" else name)
    if oid:
        return oid
    folder = f"{DIR}/objects/{name[:2]}"
    ok = re.fullmatch(r"[0-9a-f]{4,40}", name) and os.path.exists(folder)
    found = [f for f in os.listdir(folder) if len(f) == 38 and (name[:2] + f).startswith(name)] if ok else []
    if len(found) != 1:
        die(f"short id {name} is ambiguous" if found else f"not a valid object name: {name}")
    return name[:2] + found[0]


# The index: the next commit's files, a line each: blob id and path. Git's own index is binary.
def read_index():
    text = open(f"{DIR}/index", encoding="utf-8", newline="").read() if os.path.exists(f"{DIR}/index") else ""
    return {line[41:]: line[:40] for line in text.split("\n") if line}


def write_index(index):
    save(f"{DIR}/index", "".join(f"{index[path]} {path}\n" for path in sorted(index)))


# .mygitignore: a name a line, * for any characters, such as *.log. A tracked file is never ignored.
IGNORE = open(".mygitignore", encoding="utf-8").read().split("\n") if os.path.exists(".mygitignore") else []
PATTERNS = [p for p in (line.strip().rstrip("/") for line in IGNORE) if p and not p.startswith("#")]
TRACKED = list(read_index())


def ignored(name, path):
    if any(file == path or file.startswith(f"{path}/") for file in TRACKED):
        return False
    return any(re.fullmatch(re.escape(pattern).replace(r"\*", ".*"), name) for pattern in PATTERNS)


# Every file under a folder, as sorted paths with /. Never .mygit or .git.
def files(folder):
    found = []
    for entry in os.scandir(folder or "."):
        path = f"{folder}/{entry.name}" if folder else entry.name
        if entry.name not in (DIR, ".git") and not ignored(entry.name, path):
            found += files(path) if entry.is_dir() else [path]
    return sorted(found)


# Write the tree of a folder of the index, after the trees of the folders in it. Gives its id.
def write_tree(index, folder=""):
    entries = {}
    for path, oid in index.items():
        if not path.startswith(folder):
            continue
        name = path[len(folder) :].split("/")[0]
        if name == path[len(folder) :]:
            entries[name] = f"100644 {name}\0".encode() + bytes.fromhex(oid)
        elif f"{name}/" not in entries:
            entries[f"{name}/"] = f"40000 {name}\0".encode() + bytes.fromhex(write_tree(index, f"{folder}{name}/"))
    # Git sorts a folder as its name with a / after it.
    return hash_object("tree", b"".join(entries[key] for key in sorted(entries)), True)


# A tree's entries: a mode, a space, a name, a zero byte, then the id as 20 bytes.
def read_tree(oid):
    data, at, entries = read_object(oid)[1], 0, []
    while at < len(data):
        space, zero = data.index(b" ", at), data.index(b"\0", at)
        entries.append((data[at:space].decode(), data[space + 1 : zero].decode(), data[zero + 1 : zero + 21].hex()))
        at = zero + 21
    return entries


# Every file of a commit: path to blob id.
def snapshot(commit, tree=None, folder=""):
    tree, found = tree or (commit and read_commit(commit)["tree"]), {}
    for mode, name, oid in read_tree(tree) if tree else []:
        if mode == "40000":
            found.update(snapshot(None, oid, f"{folder}{name}/"))
        else:
            found[folder + name] = oid
    return found


# A commit: its tree, its parents, who made it and when, then the message.
def commit_tree(tree, parents, message):
    env = os.environ
    date = env.get("GIT_AUTHOR_DATE", f"{int(time.time())} +0000")
    who = f"{env.get('GIT_AUTHOR_NAME', 'You')} <{env.get('GIT_AUTHOR_EMAIL', 'you@example.com')}> {date}"
    text = [f"tree {tree}", *[f"parent {oid}" for oid in parents], f"author {who}", f"committer {who}", "", message, ""]
    return hash_object("commit", "\n".join(text).encode(), True)


def read_commit(oid):
    text = read_object(oid)[1].decode()
    parents = re.findall(r"^parent (\w+)$", text, re.M)
    date = int(re.search(r"^committer .* (\d+) \S+$", text, re.M)[1])
    return {"tree": text[5:45], "parents": parents, "date": date, "message": text[text.index("\n\n") + 2 :].strip()}


# Each path that differs, with git's letters: index against last commit, folder against index.
def changes():
    last, index, found = snapshot(tip(branch())), read_index(), []
    work = {path: hash_object("blob", open(path, "rb").read(), False) for path in files("")}
    for path in sorted({*last, *index, *work}):
        was, staged, now = last.get(path), index.get(path), work.get(path)
        if not was and not staged:
            found.append(("??", path))
        x = " " if was == staged else "A" if not was else "D" if not staged else "M"
        y = " " if not staged or staged == now else "D" if not now else "M"
        if staged and x + y != "  ":
            found.append((x + y, path))
        elif not staged and was:
            found.append((f"{x} ", path))
    return found


# Stop if a change would be lost: a changed file, or an untracked one in the way.
def guard(next_files):
    if any(code != "??" or path in next_files for code, path in changes()):
        die("your changes would be lost: commit them first")


# Make the folder and the index hold these files.
def move_to(next_files):
    index = read_index()
    for path in index:
        if path not in next_files and os.path.exists(path):
            os.remove(path)
            # A folder left empty goes too, as in git.
            folder = os.path.dirname(path)
            while folder and os.path.isdir(folder) and not os.listdir(folder):
                os.rmdir(folder)
                folder = os.path.dirname(folder)
    for path, oid in next_files.items():
        if index.get(path) != oid or not os.path.exists(path):
            if "/" in path:
                os.makedirs(path[: path.rindex("/")], exist_ok=True)
            with open(path, "wb") as file:
                file.write(read_object(oid)[1])
    write_index(next_files)


# The longest common subsequence of two lists of lines: the pairs of places that match.
def lcs(a, b):
    size = [[0] * (len(b) + 1) for _ in range(len(a) + 1)]
    for i in range(len(a) - 1, -1, -1):
        for j in range(len(b) - 1, -1, -1):
            size[i][j] = size[i + 1][j + 1] + 1 if a[i] == b[j] else max(size[i + 1][j], size[i][j + 1])
    pairs, i, j = [], 0, 0
    while i < len(a) and j < len(b):
        if a[i] == b[j]:
            pairs.append((i, j))
            i, j = i + 1, j + 1
        elif size[i + 1][j] >= size[i][j + 1]:
            i += 1
        else:
            j += 1
    return pairs


# The merge base: a commit a and b both reach that no other such commit comes after, the first met from b.
def merge_base(a, b):
    def reach(*oids):
        seen, todo = {}, list(oids)
        while todo:
            each = todo.pop(0)
            if each not in seen:
                todo += read_commit(each)["parents"]
            seen[each] = True
        return list(seen)

    mine = set(reach(a))
    common = [oid for oid in reach(b) if oid in mine]
    # One walk from all their parents finds each common commit that another one comes after.
    older = set(reach(*[parent for oid in common for parent in read_commit(oid)["parents"]]))
    return next((oid for oid in common if oid not in older), None)


def lines(data):
    return data.decode(errors="replace").removesuffix("\n").split("\n") if data else []


# Merge a file: take what one side changed, and mark where both changed the same lines.
def merge_file(ids, name):
    b, o, t = [lines(read_object(oid)[1]) if oid else [] for oid in ids]
    mo, mt = dict(lcs(b, o)), dict(lcs(b, t))
    out, i, j, k, conflict = [], 0, 0, 0, False
    for x in range(len(b) + 1):
        if x < len(b) and not (x in mo and x in mt):
            continue
        y, z = (mo[x], mt[x]) if x < len(b) else (len(o), len(t))
        base, ours, theirs = b[i:x], o[j:y], t[k:z]
        if ours in (base, theirs):
            out += theirs
        elif theirs == base:
            out += ours
        else:
            out += ["<<<<<<< HEAD", *ours, "=======", *theirs, f">>>>>>> {name}"]
            conflict = True
        if x < len(b):
            out.append(b[x])
        i, j, k = x + 1, y + 1, z + 1
    return hash_object("blob", "".join(line + "\n" for line in out).encode(), True), conflict


if command and command != "init" and not os.path.exists(DIR):
    die("not a mygit repository: run mygit init first")
if command == "init":
    if os.path.exists(DIR):
        print("a mygit repository is already here")
    else:
        os.makedirs(f"{DIR}/objects")
        os.makedirs(f"{DIR}/refs/heads")
        save(f"{DIR}/HEAD", "ref: refs/heads/main\n")
        print("Initialized empty mygit repository in .mygit")
elif command == "hash-object":
    file = args[-1] if args else None
    if not file or not os.path.isfile(file):
        die(f"could not read {file or 'a file'}")
    with open(file, "rb") as f:
        print(hash_object("blob", f.read(), args[0] == "-w"))
elif command == "cat-file":
    if args[:1] not in (["-t"], ["-p"]) or len(args) < 2:
        die("usage: mygit cat-file (-t | -p) <object>")
    oid = resolve(args[1])
    kind, content = read_object(oid)
    if args[0] == "-t":
        print(kind)
    elif kind == "tree":
        for mode, name, each in read_tree(oid):
            print(f"{mode:0>6} {'tree' if mode == '40000' else 'blob'} {each} {name}")
    else:
        sys.stdout.buffer.write(content)
elif command == "add":
    if not args:
        die("usage: mygit add <path>...")
    index = read_index()
    for arg in args:
        path = re.sub(r"^\.(/|$)", "", arg.replace("\\", "/")).rstrip("/")
        found = (files(path) if os.path.isdir(path or ".") else [path]) if not path or os.path.exists(path) else []
        # A file in the index that is gone from the folder is staged as deleted.
        inside = [file for file in index if not path or file == path or file.startswith(f"{path}/")]
        if not found and not inside:
            die(f"pathspec '{arg}' did not match any files")
        for file in inside:
            if not os.path.exists(file):
                del index[file]
        for file in found:
            index[file] = hash_object("blob", open(file, "rb").read(), True)
    write_index(index)
elif command == "write-tree":
    print(write_tree(read_index()))
elif command == "commit-tree":
    at = args.index("-m") if "-m" in args else -1
    parents = [resolve(word) for i, word in enumerate(args) if i and args[i - 1] == "-p"]
    if not args or at < 0 or at + 1 >= len(args) or not args[at + 1]:
        die("usage: mygit commit-tree <tree> [-p <parent>] -m <message>")
    print(commit_tree(resolve(args[0]), parents, args[at + 1]))
elif command == "commit":
    if args[:1] != ["-m"] or len(args) < 2 or not args[1]:
        die("usage: mygit commit -m <message>")
    index, parent = read_index(), tip(branch())
    # A merge stopped by a conflict left MERGE_HEAD: the commit that ends it has it as second parent.
    merging = [open(f"{DIR}/MERGE_HEAD").read().strip()] if os.path.exists(f"{DIR}/MERGE_HEAD") else []
    marked = [path for path, oid in index.items() if merging and re.search(rb"^<<<<<<< ", read_object(oid)[1], re.M)]
    if marked:
        die(f"{marked[0]} still has conflict markers: fix it, add it, then commit")
    tree = write_tree(index)
    if parent and not merging and read_commit(parent)["tree"] == tree:
        die("nothing to commit, working tree clean")
    oid = commit_tree(tree, [parent, *merging] if parent else [], args[1])
    save(f"{DIR}/refs/heads/{branch()}", f"{oid}\n")
    if merging:
        os.remove(f"{DIR}/MERGE_HEAD")
    print(f"[{branch()} {oid[:7]}] {args[1]}")
elif command == "log":
    seen, todo = set(), {resolve("HEAD"): read_commit(resolve("HEAD"))}
    while todo:
        # Newest first, as git log shows them; the id breaks a tie.
        oid = min(todo, key=lambda each: (-todo[each]["date"], each))
        commit = todo.pop(oid)
        seen.add(oid)
        print(f"{oid[:7]} {commit['message']}")
        for parent in commit["parents"]:
            if parent not in seen:
                todo[parent] = read_commit(parent)
elif command == "status":
    found = changes()
    print("\n".join(f"{code} {path}" for code, path in found) if found else "nothing to commit, working tree clean")
elif command == "diff":
    for path, oid in read_index().items():
        now = open(path, "rb").read() if os.path.exists(path) else b""
        if hash_object("blob", now, False) == oid:
            continue
        a, b = (data.decode(errors="replace").removesuffix("\n").split("\n") if data else [] for data in (read_object(oid)[1], now))
        out, i, j = [f"--- a/{path}", f"+++ b/{path}"], 0, 0
        for x, y in [*lcs(a, b), (len(a), len(b))]:
            out += [f"-{line}" for line in a[i:x]] + [f"+{line}" for line in b[j:y]] + [f" {line}" for line in a[x : x + 1]]
            i, j = x + 1, y + 1
        print("\n".join(out))
elif command == "branch":
    name = args[0] if args else ""
    # A name that ends in .lock would clash with the lock files.
    if not name:
        for each in sorted(each for each in os.listdir(f"{DIR}/refs/heads") if not each.endswith(".lock")):
            print(f"{'*' if each == branch() else ' '} {each}")
    elif not re.fullmatch(r"\w[\w.-]*", name, re.ASCII) or name.endswith(".lock"):
        die(f"'{name}' is not a good branch name")
    elif tip(name):
        die(f"a branch named '{name}' already exists")
    else:
        save(f"{DIR}/refs/heads/{name}", f"{resolve('HEAD')}\n")
elif command == "checkout":
    name = args[0] if args else ""
    next_files = snapshot(tip(name) or die(f"no branch named '{name}'"))
    guard(next_files)
    move_to(next_files)
    save(f"{DIR}/HEAD", f"ref: refs/heads/{name}\n")
    print(f"switched to branch '{name}'")
elif command == "merge-base":
    if len(args) != 2:
        die("usage: mygit merge-base <commit> <commit>")
    print(merge_base(resolve(args[0]), resolve(args[1])) or "no common commit")
elif command == "merge":
    name = args[0] if args else ""
    theirs = tip(name) or die(f"no branch named '{name}'")
    ours = resolve("HEAD")
    base = merge_base(ours, theirs)
    if base == theirs:
        print("already up to date")
    elif base == ours:
        next_files = snapshot(theirs)
        guard(next_files)
        move_to(next_files)
        save(f"{DIR}/refs/heads/{branch()}", f"{theirs}\n")
        print(f"fast-forward to {theirs[:7]}")
    else:
        # For each file: if one side left it as the base had it, take the other side's.
        b, o, t = snapshot(base), snapshot(ours), snapshot(theirs)
        next_files = {}
        conflicts = []
        for path in sorted({*b, *o, *t}):
            was, mine, other = b.get(path), o.get(path), t.get(path)
            oid = other if was == mine else mine
            if mine != other and was != other and was != mine:
                oid, conflict = merge_file([was, mine, other], name)
                if conflict:
                    conflicts.append(path)
            if oid:
                next_files[path] = oid
        guard(next_files)
        move_to(next_files)
        if conflicts:
            # Stop with markers in the files, and MERGE_HEAD to say what is being merged.
            save(f"{DIR}/MERGE_HEAD", f"{theirs}\n")
            print(f"conflict in {', '.join(conflicts)}: fix, add, then commit")
            sys.exit(1)
        oid = commit_tree(write_tree(next_files), [ours, theirs], f"Merge branch '{name}'")
        save(f"{DIR}/refs/heads/{branch()}", f"{oid}\n")
        print(f"merged '{name}' as {oid[:7]}")
elif command:
    die(f"'{command}' is not a mygit command")
else:
    print("usage: mygit <command> [<args>]")
