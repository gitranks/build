# jobs: a job queue, written from nothing, with no library.
# You add jobs, and workers take them and do them, one at a time. Start it with: python jobs.py
import sys

# Read and write UTF-8 with plain line ends on every system, Windows too.
sys.stdin.reconfigure(encoding="utf-8")
sys.stdout.reconfigure(encoding="utf-8", newline="\n")
print("jobs: started. It does nothing yet.")
