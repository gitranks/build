# vm

A bytecode machine and a compiler for a small language, written from nothing, with no library, one step at a time
with GitRanks Build.

Start it in this folder with `node vm.ts`, then type a command and press Enter: `run 1 + 2 * 3`, then
`dis 1 + 2 * 3`. `help` lists every command, and `exit` stops it.

The compiler reads a line of the language in one pass and writes bytecode: an opcode of one byte, and for some
opcodes an operand of two bytes. The machine reads those bytes back and runs them on a stack of numbers. Functions
get a frame each, with their own slots and the address to return to.
