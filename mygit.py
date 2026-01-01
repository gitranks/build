# mygit: a version control system like Git, written from nothing, with no library.
# Run it in a folder: python mygit.py <command>
import sys

command, args = (sys.argv[1:2] or [""])[0], sys.argv[2:]


# Stop with a message and exit code 1, as git does.
def die(message):
    sys.exit(f"fatal: {message}")


if command:
    die(f"'{command}' is not a mygit command")
else:
    print("usage: mygit <command> [<args>]")
