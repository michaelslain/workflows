# Changing the look itself

Rung 3: a token's value, the palette, the type, a surface concept, or a rule in `DESIGN.md`. It
is the only rung that needs the user, because it changes what every other rung is checked against.

A new design system, or one that replaces the whole look, starts with human collaboration
(`~/.claude/rules/human-collaboration.md`): one open prompt for the user's own taste, with what is
already known and the directions in view, before any prototype. It waits for their words in every
kind of run.

1. **Say what would change and what it reaches**, in one or two lines, with the count of files that
   use it (`audit.mjs --json`, or a search for the token).
2. **Prototypes** ([prototypes.md](prototypes.md)), on two or three real surfaces at once so the
   change is seen where it lands, with any inspiration read first. Rounds until the user picks.
3. **`DESIGN.md` first.** Write the picked look into it: the token values in the frontmatter, the
   prose and named rules in the body. Keep the `governance:` block intact and read it back with
   `manifest.mjs --root .`. The user reads this diff before anything else is built.
4. **Measure the distance.** `audit.mjs --root . --manifest DESIGN.md --json` against the old code
   is the list of what has to move.
5. **Propagate root first**: the token file, then the primitives, then composites. A composite
   that needs its own edit to take the new look is a missing prop or part on a primitive: fix it
   there. The steps of one layer are disjoint and run in parallel; the next layer starts when the
   gate is clean on the one before.
6. **Look at everything**: `look.ts --all` against main, read as in [look.md](look.md), in batches
   as [sweep.md](sweep.md) describes when the story count is large.
7. Regenerate the catalogue, prune the baseline, and record the ruling in the corrections file.

Rungs 1 and 2 never change a token's value or a rule. When one of them finds that the look itself
is the problem, that is one line to the user naming the rule, not an edit.
