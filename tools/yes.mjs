// yes: writes y again and again for 5 seconds, and stops at once when the pipe it writes into is closed.
import { writeSync } from "node:fs";

const pause = new Int32Array(new SharedArrayBuffer(4));
const end = Date.now() + 5000;
try {
  while (Date.now() < end) {
    writeSync(1, "y\n");
    Atomics.wait(pause, 0, 0, 10); // wait 10 milliseconds
  }
  writeSync(2, "yes: nobody closed the pipe in 5 seconds\n");
} catch {}
