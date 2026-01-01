# vm: a bytecode machine, and a compiler from a small language to its bytecode, written from nothing.
# You type run 1 + 2 * 3 and it answers 7. Start it with: python vm.py
import sys

sys.stdin.reconfigure(encoding="utf-8", errors="replace", newline=None)  # a line ends at \n, \r or both
sys.stdout.reconfigure(encoding="utf-8", newline="\n")

print("vm: started. It does nothing yet.")
