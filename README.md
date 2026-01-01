# jobs

A job queue written from nothing, with no library, one step at a time with GitRanks Build.

Start it in this folder with `python3 jobs.py` on macOS and Linux, or `python jobs.py` on Windows (`py jobs.py` if
`python` is not found). Then type a command and press Enter: `add send email`, then `work`, then `status`. `help`
lists every command, and `exit` stops it.

Workers take the jobs one at a time and do them. A job that fails is tried again later, and one that fails too
often goes to the dead letters. The clock moves only when you type `tick`, so every run goes the same way. What
the queue holds is written down in `jobs.log`, in this folder, so it is still there when you start jobs again.
