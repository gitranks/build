# notes

Search over your own notes, and answers from them, written from nothing with no library, one step at a time with
GitRanks Build. Start it here with `python3 notes.py` (on Windows `python notes.py` or `py notes.py`), then type
`add notes`, `search` and `ask`.

## The models

Two free models on your computer, served by Ollama: nomic-embed-text (274 MB of disk) turns text into numbers, and
Qwen 2.5 3B (1.9 GB of disk, about 3 GB of memory) writes the answers. The checks need neither.

1. Get Ollama from https://ollama.com/download: on macOS 14 or later open Ollama.dmg and move Ollama to Applications;
   on Windows 10 22H2 or later run OllamaSetup.exe; on Linux `curl -fsSL https://ollama.com/install.sh | sh`.
2. In a terminal: `ollama pull nomic-embed-text`, then `ollama pull qwen2.5:3b`.

Ollama answers at http://127.0.0.1:11434 while it runs: open the app, or run `ollama serve`. `--embed-model`, `--model`
and `--url` pick other models and servers that speak the OpenAI API. A paid server's key goes in NOTES_API_KEY.
