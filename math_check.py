# Example tests: tr finds this file because its name ends in _check.py.
import asyncio
import math
import random

@test("adds two numbers")
def _():
    expect(1 + 1).to_be(2)


@test("fails on purpose, so you see a failure")
def _():
    expect("tr".upper()).to_be("Tr")


@test("compares lists item by item")
def _():
    expect([1, 2, {"three": 3}]).to_equal([1, 2, {"three": 3}])


with describe("a basket"):
    items = []

    @before_each
    def _():
        items[:] = ["apple"]

    @test("starts with one item")
    def _():
        expect(len(items)).to_be(1)

    @test("takes another")
    def _():
        items.append("pear")
        expect(len(items)).to_be(2)


@test.skip("not written yet")
def _():
    pass


@test("waits for a coroutine")
async def _():
    answer = await asyncio.sleep(0, 42)
    expect(answer).to_be(42)


@test("never ends, so it fails after 100 ms", ms=100)
async def _():
    await asyncio.sleep(3600)


@test("a mock records its calls")
def _():
    send = mock()
    send("hi", 2)
    expect(send).to_have_been_called_with("hi", 2)


@test("a mock answers what you tell it to")
def _():
    price = mock().returns(5)
    expect(price("pear")).to_be(5)


@test("a spy records math.floor and still calls it")
def _():
    floor = spy_on(math, "floor")
    expect(math.floor(2.7)).to_be(2)
    expect(floor).to_have_been_called_with(2.7)
    floor.restore()


@test("a spy can replace random.random")
def _():
    fake = spy_on(random, "random").returns(0.5)
    expect(random.random()).to_be(0.5)
    fake.restore()
