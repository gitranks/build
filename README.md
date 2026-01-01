# minish

A small command shell written from nothing, with no library, one step at a time with GitRanks Build.

Start it in this folder with `python minish.py` (`py minish.py` on Windows, `python3 minish.py` on macOS and Linux
if `python` is not there), then type a command and press Enter, such as `echo hello`. `exit` stops it, and so does
the end of the input: Ctrl+D on macOS and Linux, Ctrl+Z then Enter on Windows.

The programs it runs are the runtime itself, so the same commands work on Linux, macOS and Windows:
`$PY -c "print(6 * 7)"`, or a small tool from `tools/`, such as `echo hi | $PY tools/upper.py`.
