# Example tests: tr finds this file because its name ends in _check.py.

@test("adds two numbers")
def _():
    if 1 + 1 != 2:
        raise ValueError("1 + 1 is not 2")
