# search

A search engine over a folder of text files, written from nothing, with no library, one step at a time with GitRanks
Build.

Start it in this folder with `python3 search.py` on macOS and Linux, or `python search.py` on Windows (`py search.py`
if `python` is not found). Type `index docs`, then `search fox`. `help` lists every command, and `exit` stops it.

search keeps its index of the `.txt` files of a folder in `index.json`, and ranks what it finds with bm25. From step 3,
`docs` holds a few small files to search: change them, or add your own.
