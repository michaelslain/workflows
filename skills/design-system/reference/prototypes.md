# Prototypes

For a look, or a way of using something, that is a real choice. The user picks from things that
work, never from descriptions.

## A round

1. **Subtract first.** List what the surface shows now and cut each row to its name and a few
   words. A layout cannot be judged through content that is too much.
2. **Four variants, one story.** `<Surface>.prototypes.stories.tsx` beside the surface (or where the
   project keeps prototype stories), all four at full height on one scrolling page, each under a
   label: its letter and the one thing it does differently (`b: tabs down the side, no header`).
   They work: clicks, typing and hover do what the real one would, on real-length content.
3. **Built in parallel**, one builder per variant (`model: sonnet`), each brief carrying the
   catalogue path, `DESIGN.md`, the constraints, the base it starts from and its one difference.
   No tests, no docs, no gate cleanup: a prototype is thrown away.
4. **Beside what it joins.** A variant of something that already has siblings in the app (another
   layout of the same thing, the same fact shown elsewhere) starts from the sibling's components, and
   the story shows one sibling next to the variants, so a look that leaves the family is seen at the pick.
5. **From the catalogue.** Variants differ in which components they arrange and how, starting from
   the project's own idiom, before any new drawn shape. A variant that needs a new part says so in
   its label; the part is built properly only if that variant is picked.
6. **Look before showing.** Read each variant's frames, at both sizes and line by line as
   [look.md](look.md) says, beside a finished surface of the same kind in the app. One that does not look like it belongs to the same app is redone before the user sees it.
7. **Check the story lists** (`curl -s <storybook>/index.json`) and hand over its address, bare, on
   the last line.

## What the user says next

| they say | do |
|---|---|
| "build b" | the real version of b through the ticket's plan, build and review; delete the prototype story in that change |
| "more like b with c's header" | four more, all starting from that base, differing in what is still open |
| "none of these" | ask what is wrong with all four in one question, then a round from that |
| a correction to one | fix it in place; it is not a new round |

A choice between two glyphs or two words is asked with both shown, never a round.

## The log

Every round is appended to `.claude/design/<slug>/rounds.md` in the main checkout, `<slug>` the
surface's name:

```
## round 2 (2026-01-14)
base: round 1's b, with c's header
story: <story id>   branch: <branch>
a: … | b: … | c: … | d: …
picked: b. "<their words>"
open: the empty state
```

A session asked to continue an exploration reads this file first and starts from the last
`picked:` and `open:` lines.

## Inspiration

A folder of images, one image, or a board's address.

1. Gather the images into `.claude/design/<slug>/inspiration/`. A board is fetched headless,
   never in a tab.
2. Read each one and write one line in `inspiration.md` beside them:
   `<file>: <what is taken from it> (literal | loose | mood only)`. Literal means the thing itself
   is to be reproduced (this exact rule weight, this grid); loose means the idea; mood only means
   nothing concrete.
3. Show the user the list and let them correct it before anything is built. Their corrections
   replace the lines.
4. The list goes into every variant's brief. Each variant's label names which lines it leans on.

Inspiration that contradicts `DESIGN.md` is rung 3: say so, and follow
[the-look.md](the-look.md).
