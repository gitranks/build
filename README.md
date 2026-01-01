# rx

A regex engine written from nothing, with no library and no re, one step at a time with GitRanks Build.

Start it in this folder with `python3 rx.py` on macOS and Linux, or `python rx.py` on Windows (`py rx.py` if
`python` is not found). Then type a command and press Enter: `match a*b aaab`, then `find cat concat`. `help`
lists every command, and `exit` stops it.

rx reads a pattern into a tree, then matches it by backtracking: it tries one way, and when the rest fails it
comes back and tries another. It works on code points, so é and 😀 are one character each.
