# Example tests: tr finds this file because its name ends in _check.py.

@test("adds two numbers")
def _():
    if 1 + 1 != 2:
        raise ValueError("1 + 1 is not 2")


@test("fails on purpose, so you see a failure")
def _():
    if "tr".upper() != "Tr":
        raise ValueError("it is TR, not Tr")
