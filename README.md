# tr

A test runner written from nothing, with no library, one step at a time with GitRanks Build.

Start it in this folder with `python3 tr.py` on macOS and Linux, or `python tr.py` on Windows (`py tr.py` if
`python` is not found). It finds every file whose name ends in `_check.py`, runs each test in it and prints `pass` or
`fail` for each, then a summary. Its exit code is 1 when a test failed, so a script or CI can tell. Add `adds` to run
only the tests whose name holds "adds", `--bail` to stop at the first failure and `--seed 42` to run the tests in a
shuffled order.

A test file marks a function with `@test("adds two numbers")` and checks with `expect(1 + 1).to_be(2)`, with
`describe`, `before_each`, `after_each`, `test.skip` and `test.only` beside them. `tr.py` gives them to the file, so
it needs no import.
