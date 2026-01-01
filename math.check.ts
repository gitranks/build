// Example tests: tr finds this file because its name ends in .check.ts.
test("adds two numbers", () => {
  expect(1 + 1).toBe(2);
});
test("fails on purpose, so you see a failure", () => {
  expect("tr".toUpperCase()).toBe("Tr");
});
