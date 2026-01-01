# yes: writes y again and again for 5 seconds, and stops at once when the pipe it writes into is closed.
import os
import sys
import time

end = time.monotonic() + 5
try:
    while time.monotonic() < end:
        os.write(1, b"y\n")
        time.sleep(0.01)
    sys.stderr.write("yes: nobody closed the pipe in 5 seconds\n")
except OSError:
    pass
