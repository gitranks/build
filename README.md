# mygit

A version control system like Git, written from nothing, with no library, one step at a time with GitRanks Build.

Make a folder named `play` here and run mygit in it with a command, as git: `python ../mygit.py init` (`python3` on
macOS and Linux), then `add .` and `commit -m "first"` the same way. Its objects are Git's, byte for byte, in `.mygit`.
A commit's author and time come from `GIT_AUTHOR_NAME`, `GIT_AUTHOR_EMAIL` and `GIT_AUTHOR_DATE`.
