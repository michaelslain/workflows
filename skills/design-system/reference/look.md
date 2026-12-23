# Looking

The check on every UI change: the stories the change can affect are shot on the branch and on
main, compared pixel by pixel, and the frames that differ are read by the session that made the
change.

## Run it

Two Storybooks: one started in the checkout that holds the change (`--head`), one on main
(`--base`). A worktree needs its own, on its own port; a running Storybook shows only the checkout
it was started in. Start any server with `--no-open` and `BROWSER=none`.

```bash
bun ~/.claude/skills/design-system/scripts/look.ts --head http://localhost:<port> --base http://localhost:<main's port> --changed
```

| it prints | meaning | do |
|---|---|---|
| `same <id>` | not one pixel differs | nothing |
| `changed <id>: <n> px in <w>x<h> at <x>,<y> // read <before> <after>` | the two crops hold the changed region | read both |
| `unsteady <id>` | it differs only where two frames of the same build differ: a caret, an animation, a clock | nothing; a story that is unsteady and should show the change gets a still state |
| `new <id> // read <after>` | no such story on main | read it whole |
| `failed <id>: <why>` | no frame | fix the story or the server; a failed frame is not a pass |
| `unseen <file>` | a changed component with no story | add the story; until then say it was not looked at |
| `wide <file>` | a stylesheet that can reach every story | run again with `--all`, or with the project's own list as `--stories` |

`--stories <id,id>` shoots a list; a project that has its own tool for "which stories does this
diff reach" names it in its overlay notes, and its output goes here. With no `--base` every frame is
`new`. Frames land in `.claude/design/look/` with a `look.json`.

## Read the frames

Read every `changed` pair and every `new` frame with the Read tool. Judge as design, not as
render: "it painted" is not a finding.

- **The change itself**: is it what was asked, in the after frame, at the place the diff box names?
- **What else moved**: a changed region larger than the intent means a neighbour shifted.
- **Edges**: where two regions meet (a border and a bar, a row and its divider) read the `.x3.png`
  crop, which repeats each pixel three times. Doubled lines, a 1px seam, a clipped glyph and a
  misjoined corner show only there.
- **Its siblings**: a new surface that stands beside others of its kind (one more layout of the same
  thing, a second place that shows the same count or state) is shot next to each of them and read as
  a set. The parts they share (a header, a row, a count, a day cell) come from the same component with
  the same props; a part that looks different says so in the report, with the reason. A before and
  after of the new surface alone cannot show this, since it has no before.
- **The checklist**: alignment, spacing from the scale, one size per job, every state, contrast on
  the real ground, overflow with a long name, and the rules in the project's `DESIGN.md`.

Clipped text is always a defect. A frame that looks unchanged while the line says `changed` is
read at x3 before it is dismissed.

A change no story can show (a native window, a canvas that pauses when hidden, a page of the real
app) is looked at with the project's own tools, named in its notes, and the same reading applies.

## What goes in the report

One line per changed surface: what changed, what was checked, what was not seen (`unseen`,
`failed`, a theme not shot). The user is given the story's address to try, never a screenshot as
proof.
