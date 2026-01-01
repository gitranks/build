# mygit: a version control system like Git, written from nothing, with no library.
# Run it in a folder: python mygit.py <command>
import hashlib
import os
import sys
import zlib

command, args = (sys.argv[1:2] or [""])[0], sys.argv[2:]
DIR = ".mygit"


# Stop with a message and exit code 1, as git does.
def die(message):
    sys.exit(f"fatal: {message}")


# Write a file of the repository.
def save(file, data):
    with open(file, "wb") as out:
        out.write(data if isinstance(data, bytes) else data.encode())


# An object is its type, its size, a zero byte and its content. Its id is the SHA-1 of those bytes.
def hash_object(kind, content, write):
    data = f"{kind} {len(content)}\0".encode() + content
    oid = hashlib.sha1(data).hexdigest()
    folder = f"{DIR}/objects/{oid[:2]}"
    if write and not os.path.exists(f"{folder}/{oid[2:]}"):
        os.makedirs(folder, exist_ok=True)
        save(f"{folder}/{oid[2:]}", zlib.compress(data))
    return oid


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
elif command:
    die(f"'{command}' is not a mygit command")
else:
    print("usage: mygit <command> [<args>]")
