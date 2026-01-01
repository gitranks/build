# minish

A small command shell written from nothing, with no library, one step at a time with GitRanks Build.

Start it in this folder with `node minish.ts`, then type a command and press Enter, such as `echo hello`.
`exit` stops it, and so does the end of the input: Ctrl+D on macOS and Linux, Ctrl+Z then Enter on Windows.

The programs it runs are the runtime itself, so the same commands work on Linux, macOS and Windows:
`$NODE -e "console.log(6 * 7)"`, or a small tool from `tools/`, such as `echo hi | $NODE tools/upper.mjs`.
