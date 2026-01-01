# head: writes the first line it reads, then stops at once, without reading the rest.
import sys

sys.stdin.reconfigure(encoding="utf-8")
sys.stdout.reconfigure(encoding="utf-8", newline="\n")
sys.stdout.write(sys.stdin.readline())
