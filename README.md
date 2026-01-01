# tok

A tokenizer written from nothing, with no library, one step at a time with GitRanks Build. It learns its pieces
of text by byte pair encoding, the way the tokenizers of language models do.

Start it in this folder with `python tok.py`, then type a command and press Enter: `help` lists every command, and
`exit` stops it. `train text.txt 50` learns 50 merges from `text.txt`, a short text you can change, and
`encode the cat sat` shows the tokens it makes.
