# tr

A test runner written from nothing, with no library, one step at a time with GitRanks Build.

Start it in this folder with `node tr.ts`. It finds every file whose name ends in `.check.ts`, runs each test in it
and prints `pass` or `fail` for each, then a summary. Its exit code is 1 when a test failed, so a script or CI can
tell. Add `adds` to run only the tests whose name holds "adds", `--bail` to stop at the first failure and `--seed 42`
to run the tests in a shuffled order.

A test file calls `test("adds two numbers", () => { expect(1 + 1).toBe(2); })`, with `describe`, `beforeEach`,
`afterEach`, `test.skip` and `test.only` beside it. `tr.ts` gives them to the file, so it needs no import.
