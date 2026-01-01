// upper: writes what it reads in capitals, each piece as soon as it comes. A reader that went away stops it.
process.stdin.setEncoding("utf8");
process.stdin.on("data", (text) => process.stdout.write(text.toUpperCase()));
process.stdout.on("error", () => process.exit(0));
