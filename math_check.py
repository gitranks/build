# Example tests: tr finds this file because its name ends in _check.py.

@test("adds two numbers")
def _():
    expect(1 + 1).to_be(2)


@test("fails on purpose, so you see a failure")
def _():
    expect("tr".upper()).to_be("Tr")


@test("compares lists item by item")
def _():
    expect([1, 2, {"three": 3}]).to_equal([1, 2, {"three": 3}])
