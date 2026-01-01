# my-client: an MCP client, written from nothing, with no library. It starts an MCP server as a child program
# and talks to it in JSON-RPC, one message a line. Start it with python client.py, then type help.
import sys

# Read and write UTF-8 with plain line ends on every system, Windows too.
sys.stdin.reconfigure(encoding="utf-8")
sys.stdout.reconfigure(encoding="utf-8", newline="\n")
sys.stderr.reconfigure(encoding="utf-8", newline="\n")
print("my-client: started. It does nothing yet.")
