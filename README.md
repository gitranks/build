# jp

A JSON parser written from nothing, with no library and without the json module that comes with Python, one step
at a time with GitRanks Build.

Start it in this folder with `python3 jp.py` on macOS and Linux, or `python jp.py` on Windows (`py jp.py` if
`python` is not found). Then type a line of JSON and press Enter: `[1, 2.5, "two", true]`, or
`{"name": "Ada", "langs": ["en", "fr"]}`. jp answers with the value it read, written back as JSON, or with the line and column of the first mistake. `pretty` writes a value over many lines, `help` lists every
command, and `exit` stops it.
