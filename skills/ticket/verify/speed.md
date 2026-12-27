---
paths: any
when: a person waits for it, it runs often, it handles a lot of rows or files, or the goal names a number
---

# Measure how fast it is

A speed is a number from this machine, taken the same way before and after. "Feels fast" and a reading of the code are
not measurements.

1. **Name what a person waits for**, from their action to the thing they wanted on screen, and measure that whole span.
   The project's own speed tools come first; its verify skills name them.
2. **Use a size that hurts**: as large as a heavy user's data, beside an ordinary one.
3. **Measure main and the branch in turn**, at least five runs each, alternating, under `nice -n 19`, with nothing
   heavy beside them. Compare medians and the slowest run. A gap smaller than main's own spread is no change.
4. **The goal names a number** → change one thing, measure, keep it only when it helped, and go again until the number is
   reached. Three changes in a row that gained nothing → stop, and report the number reached, where the rest of the
   time goes and what it would take.
5. **No number named** → the branch may not be slower than main where a person waits.

**Say:** `speed: <what> <main's median> → <branch's median> (slowest <a> → <b>, <n> runs, <size>); target <number or none>`
