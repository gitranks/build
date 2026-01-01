# limiter

A rate limiter written from nothing, with no library, one step at a time with GitRanks Build.

Start it in this folder with `python3 limiter.py` on macOS and Linux, or `python limiter.py` on Windows
(`py limiter.py` if `python` is not found). Then type a command and press Enter: `hit alice`, then `wait 2.5`.
`help` lists every command, and `exit` stops it.

The limiter has a clock of its own that only `wait` moves, so you can try a burst at the edge of a window as often
as you like, and every run answers the same.
