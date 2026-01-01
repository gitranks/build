// Example tests: tr finds this file because its name ends in .check.ts.
test("adds two numbers", () => {
  if (1 + 1 !== 2) throw new Error("1 + 1 is not 2");
});
test("fails on purpose, so you see a failure", () => {
  if ("tr".toUpperCase() !== "Tr") throw new Error("it is TR, not Tr");
});
