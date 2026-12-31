# Review — in this order, each one only after the last passes

Nothing is committed before step 4: a gate run on code the review then changes is run again.

## 1. The quick checks and the change's own tests

The quick checks the notes' Gates name (the gate's checks that take seconds and need no place in the
test line), the focused tests of every piece the change adds, and a typecheck of every workspace it
touched. Red → fix it here, where it costs seconds and not a place in the line.

## 2. The look, for anything a person sees

Claude looks; the user is never the first to see it.

- Start the project's visual surface from this worktree, on a port of this ticket's block. A
  running one sees only the checkout it was started in.
- Run the design skill's `look.ts` with this worktree's surface as `--head` and main's as `--base`
  (`~/.claude/skills/design-system/reference/look.md`). It shoots the stories the branch can
  affect on both and names the frames that differ. Many places changed by one shared fix → two of them, as that page says.
- This session reads every changed and new frame, before and after and in the full window, and judges it as design against
  the plan's What-a-person-sees list: every line followed to its end, alignment, contrast, labels, spacing, hierarchy, clipped
  text, and at x3 where edges meet. No other model judges a frame. A count or a passing interaction
  test proves it mounted, not that it looks right.
- States a story does not hold at load (hover, editing, selected, error) are driven and shot with
  the project's visual tools, and read the same way.

**A behaviour change is run, not typechecked:** drive the flow headless in the worktree's app, on
input as hard as the goal's words and of the kind the feature reads, in every state the words
cover. What only the packaged or desktop app has (a restart, a native dialog, a window state) is
run there. A probe never raises a system prompt, and an app it starts stays off the screen, out of the Dock and
out of front (`ticket/SKILL.md`, "Rules for the whole run").

**Then the verify skills.** Each is a short file that says how to check one kind of thing by using it. No session has them in
its list of skills: a ticket reads the ones it needs, here.

```bash
bun ~/.claude/skills/roadmap/scripts/verify.ts          # in the worktree, against main
```

It prints the ones the changed files call for, which are always done, and the rest with one line each: do every one whose
line is true of this change. Read the file, do what it says, and keep the `Say:` line it asks for. What they find is
fixed here, before the review. A change with nothing to run (words, docs, a rename) says `verified: nothing to run`.
They come on top of the automatic tests, and a fault one finds gets a test. A way of checking that the project will need again is
written as a new file in its overlay's `verify/` folder; one every project needs is filed in `~/.claude/workflow/engine-requests.md`.

## 3. One fresh review

`git add -A`, then one `reviewer` agent, `model: opus`, `effort: high`, once per ticket. A hook refuses
a second full review: fix what the first found, leave the fixes unstaged, and have a reviewer check
only those (`git diff`; `reference/claude-project.md`, "No", step 3).

```
Worktree: <absolute path>, branch <slug>, base <sha>. The change is not committed.
Run the built-in /code-review with exactly these args: `high git diff <base> in <absolute path>`.
Never <base> alone: it then reviews that commit, already on main, and not this change.
Read first: <the plan's path> (the goal quoted at its top is what the change must do; Rules for
builders are the conventions it must keep).
Evidence: the output of step 1's checks at <path>; the proof output of each step and what the verify skills
showed, below.
<the proof lines>

Report findings most severe first, each with file, line, what goes wrong and with what input.
Say which you verified by running something, under `nice -n 19`. Change no files. Start no reviewers
of your own.
```

A ticket the user tries themselves has its look judged by them: its brief tells the reviewer to leave
appearance out and read the behaviour behind it (`reference/claude-project.md`, "Reviewed while it waits").

**A security review as well**, the built-in `/security-review` run the same way by a second
`reviewer`, when the diff touches access checks, tokens, secrets, routes, anything that parses
outside input, or anything that runs a command. The diff `/security-review` loads by
itself is empty for an uncommitted change: the brief says to review `git diff <base>` instead. It also names the
project's `security.md` when `project.ts` prints one: what is protected, from whom, what every change keeps, and what is accepted.

## 4. The commit, through the gate

Rerun step 1's checks when fixes were made, then commit once (`reference/build.md`, "The commit"), and
run those slow suites the gate leaves for later that the change's files reach. A ticket never runs the
repo's whole test set on its branch: the push runs it once for everything that landed, and every
ticket's tests wait in one line behind it. A later fix reruns only what changed since the last full pass.

## 5. A benchmark, only when the plan named a number

Run it on the branch and on the base, the same way, and report both. A gain is the difference, not
the branch's number alone. A skipped or unsafe result is not a pass.

## What comes out

Every finding goes through Repeat: fixed as a new plan step, own work for the next round, bound for
the Roadmap, or dropped with a reason. A finding the reviewer could not verify is checked before it
is acted on. The End report's "Review caught" names each one that was fixed.
