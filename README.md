# chat

A chat client for a model, written from nothing with GitRanks Build. Start it here with `python3 chat.py`
(`py chat.py` on Windows), type a message and press Enter. `/help` lists the commands.

## The model

It asks a free model on your own computer: Qwen 2.5 3B, served by Ollama.

1. Get Ollama from https://ollama.com/download (on Linux: `curl -fsSL https://ollama.com/install.sh | sh`).
2. In a terminal: `ollama pull qwen2.5:3b`, then try it: `ollama run qwen2.5:3b "Say hello"`

The model takes 1.9 GB of disk and about 3 GB of memory, so 8 GB of memory is enough; Ollama itself up to 4 GB of
disk. It answers at http://127.0.0.1:11434: if the chat gets no answer, open the Ollama app or run `ollama serve`.

`--url` and `--model` pick another server of the OpenAI chat API and its model, such as LM Studio's:
`--url http://127.0.0.1:1234/v1`. A key goes in the environment variable `CHAT_API_KEY`, and the chat never prints
it. A paid server charges for every token: set a spending limit there first. `--timeout 30` gives up after 30
seconds of silence (60 when left out).
