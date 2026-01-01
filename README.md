# server

A model server written from nothing, with no library, one step at a time with GitRanks Build.

Start it in this folder with `python3 server.py` on macOS and Linux, or `python server.py` on Windows
(`py server.py` if `python` is not found). Then type a command and press Enter: `send ana 3`, then `tick 200`,
then `report`. `help` lists every command, and `exit` stops it.

Callers send requests, and each request asks for a reply of so many tokens. A slow stand-in model writes the
replies one token a step, for a batch of requests at once, and each token goes back to its caller at once. The
server picks who is on the model at each step, refuses work it cannot take, and measures tokens a second against
how long callers wait. The clock moves only when you type `tick`, so every run goes the same way.
