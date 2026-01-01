# tpl

A small template engine written from nothing, with no library, one step at a time with GitRanks Build.

Start it in this folder with `python tpl.py` (`py tpl.py` on Windows), then type a command and press Enter, such as
`render pages/hello.html data/ada.json`. `help` lists every command, and `exit` stops it.

A page is HTML with names in it, such as `{{ user.name }}`, filters, such as `{{ name | upper }}`, and tags:
`{% if %}`, `{% for %}` and `{% include %}`. tpl escapes every value for HTML unless it is marked `| safe`, and
names the file, line and column of each mistake. The pages to try are in `pages`, and the data in `data`.
