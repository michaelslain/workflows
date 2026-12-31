# One Cause Check Two

_When many things share one cause, fix the cause and check two of them, never all of them_

One fix in one shared place (a component, a token, a helper, a script) behaves the same everywhere it is used, so
looking at every use only repeats the answer and loads the machine.

- **Two**: an ordinary one, and the one most likely to differ (the largest, smallest or oddest use).
- **Before that, one search** for uses that do not go through the shared place, such as an override or a copy. Each of
  those is its own cause and gets its own check.
- **One of the two is wrong** → the cause was not the only one. Find what differs, then check two again; do not widen to all.
- **Finding the cause works the same way**: two examples that fail alike are enough to start looking.
- **Counting is not checking.** How many places a fix reaches comes from a search of the code, not from opening each.
- **All of them only when** the user asks for it, or each one is its own work (a list of separate edits, a whole new look).
  The tests a gate picks still run.
- A dispatch that fixes or checks many alike things carries this in its brief.

**Why:** the extra checks cost usage, battery and time, and find nothing the first two did not.
