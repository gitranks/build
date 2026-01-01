// Example tests: tr finds this file because its name ends in .check.ts.
test("adds two numbers", () => {
  expect(1 + 1).toBe(2);
});
test("fails on purpose, so you see a failure", () => {
  expect("tr".toUpperCase()).toBe("Tr");
});
test("compares lists item by item", () => {
  expect([1, 2, { three: 3 }]).toEqual([1, 2, { three: 3 }]);
});
describe("a basket", () => {
  let items: string[] = [];
  beforeEach(() => {
    items = ["apple"];
  });
  test("starts with one item", () => {
    expect(items.length).toBe(1);
  });
  test("takes another", () => {
    items.push("pear");
    expect(items.length).toBe(2);
  });
});
test.skip("not written yet", () => {});
test("waits for a promise", async () => {
  const answer = await Promise.resolve(42);
  expect(answer).toBe(42);
});
test("never ends, so it fails after 100 ms", () => new Promise(() => {}), 100);
test("a mock records its calls", () => {
  const send = mock();
  send("hi", 2);
  expect(send).toHaveBeenCalledWith("hi", 2);
});
test("a mock answers what you tell it to", () => {
  const price = mock().returns(5);
  expect(price("pear")).toBe(5);
});
test("a spy records Math.floor and still calls it", () => {
  const floor = spyOn(Math, "floor");
  expect(Math.floor(2.7)).toBe(2);
  expect(floor).toHaveBeenCalledWith(2.7);
  floor.restore();
});
test("a spy can replace Math.random", () => {
  const fake = spyOn(Math, "random").returns(0.5);
  expect(Math.random()).toBe(0.5);
  fake.restore();
});
