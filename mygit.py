# mygit: a version control system like Git, written from nothing, with no library.
# Run it in a folder: python mygit.py <command>
import os
import sys

command, args = (sys.argv[1:2] or [""])[0], sys.argv[2:]
DIR = ".mygit"


# Stop with a message and exit code 1, as git does.
def die(message):
    sys.exit(f"fatal: {message}")


# Write a file of the repository.
def save(file, data):
    with open(file, "wb") as out:
        out.write(data if isinstance(data, bytes) else data.encode())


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
elif command:
    die(f"'{command}' is not a mygit command")
else:
    print("usage: mygit <command> [<args>]")
