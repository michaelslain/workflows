# Start — the claim, the worktree, the goal file

Read at the start of every `/ticket`. It ends with a worktree this session owns, a goal file, and
one chat message saying what the ticket is.

Take the first case that matches.

## A. The ticket was handed off: resume, never restart

`bun ~/.claude/skills/roadmap/scripts/tk.ts resumes` lists `T<n> <status> [held] <file>` for every
ticket a session handed off. When it lists this ticket:

1. A ticket marked `held` is never resumed: say so and stop. A `(missing)` file stops the run with
   that line.
2. Read the file. It names the worktree and branch, the state, what is left and what is still
   running. A plan (`.claude/plans/…`) is continued from its first unticked step. A file titled
   `T<n> resumes here` was written by a script after the last session died: read the plan it names,
   then `git status` and `git diff` in the worktree, and decide for each uncommitted file whether it
   belongs to a ticked step, the step that was running (finish it) or nothing (ask before deleting).
   Its transcript is read only when the plan and the diff do not say where the work stopped. An older handoff
   that ends in a command line is read for its facts only: the command is not run, its words are
   the goal of what is left, and any file it points to holds the remaining items.
3. Say what the ticket is (case B step 2's message).
4. Claim it: `tk start T<n> --branch <that branch> --session "<this session's name> [<session
   uuid>]" --takeover`, then `mq.ts ticket <branch> T<n>`.
5. Work in that worktree, on that branch. No new worktree, no new branch stacked on it. A worktree
   that is gone while its branch remains is made again from the branch (`git worktree add <path>
   <branch>`, then lock it).
6. When the ticket changes UI, load the design skill and read the project's design files before
   touching or handing over any of it, and judge every surface the branch changed against main before the End report, whoever
   built it.
7. Run the Checks' ruling row, then go on from the plan: Build when steps are left, Plan when the
   handoff holds no plan.

## B. `/ticket T<n>`

1. **Read the card:** `tk show T<n>`. `queued, ready` → go on. `queued` in another column
   (`waiting`, `question`, `back burner`) → stop with that line. `in progress` under this session's
   id → go on. `in progress` under another id → stop with one line naming that session. `landed` →
   stop and say so.
2. **Say what the ticket is**, as the text of the message that runs the next step (a message alone
   ends the turn): `T<n>: <title>`, one or two plain sentences on what it changes for the user and
   why it was filed, in product words with no file names, then the rename command alone in a
   fenced block:
   ```
   /rename T<n> <title>
   ```
3. **Choose the slug:** a two-or-three-word kebab noun for the title. When
   `.claude/worktrees/<slug>` or branch `<slug>` exists, take `<slug>-2`.
4. **Claim it**, before any worktree exists: `tk start T<n> --branch <slug> --session "<this
   session's name> [<session uuid>]"`, then `mq.ts ticket <slug> T<n>`. The uuid is what `echo
   "$CLAUDE_CODE_SESSION_ID"` prints, pasted as text. `started T<n> on <slug>` → go on. A refusal
   stops the run with its line, with nothing created.
5. **Write the goal file:** `tk goal T<n> --branch <slug>` writes `.claude/tickets/T<n>.md` in the
   main checkout from the card's open items and prints its path, after the ticket's size (`deep`
   means the sorter expects a plan of several steps; it is a hint for Plan, not a mode).
6. **Read what stands behind it**, before any plan: the idea's pages when the goal file holds them, and the project's product
   and security pages when `project.ts` prints `docs`. They are private: nothing of them goes in the repo, a commit or a pull
   request. The build serves the idea's "What we want and why"; where the code shows "How it is built" to be wrong, build
   what is right and say so in the report.
7. **Make the worktree** (below).

## C. `/ticket <an idea>`, in a repo with a Roadmap

The user wants it built now, in this session. Never offer the queue instead. Send the roadmap
session `ticket: new "<title>" (user's words: "<their words>"), claim it now on <slug> by <this
session's name> [<session uuid>], not queued`, wait for `ticket T<n> → <slug>`, then case B from
step 5.

## D. No Roadmap in this repo

`project.ts` exits non-zero. The goal is the user's words: write them, quoted, at the top of the
plan file. Choose the slug and make the worktree. Every `tk` and `mq` step in the other files is
left out, the run file is not kept, and Finish stops at the local commit.

## E. `/ticket <a file>`

- **A plan or handoff file** (it names a worktree and branch): continue that branch in that
  worktree, as case A steps 2, 5, 6 and 7 say. It needs no ticket: when `tk list --json` shows a
  ticket in progress on that branch, claim it as case A step 4 does; otherwise make no claim, and
  Finish queues the branch with no ticket on it.
- **Any other file** is the idea, in the user's words: case C with a Roadmap, case D without.

## The worktree

```
~/.claude/skills/roadmap/scripts/mk-worktree <slug> main
```

It branches off local `main` (never `origin/main`, and never after a `git fetch`), installs with
the lockfile's own package manager, copies the gitignored files `.worktreeinclude` names, locks the
worktree as live, and prints its path. A failed install removes the worktree and branch again. It
starts no server and opens no tab. When it takes a name other than the claimed slug, claim again
with the new branch before the first edit.

Then, once:

- **The run's start:** `date '+%s %Y-%m-%dT%H:%M:%S%z'`, written as `started:` in the plan header.
- **A block of ports**, when the ticket will start any server: the first `<base>` from 6100, in
  steps of 100, where `lsof -nP -iTCP:<base>-<base+99> -sTCP:LISTEN` is empty and `mkdir -p
  /tmp/ticket-ports && mkdir /tmp/ticket-ports/<base>` succeeds. The `mkdir` is the claim. A claim
  directory older than a day is stale: `rmdir` it. Write `ports: <base>` in the plan header; every
  server of this ticket takes a port from the block.
- **`.claude/` is gitignored** in the repo; add it if not.

## Explore, before Checks

Read the files and surfaces the goal names or implies, the `CLAUDE.md` section for that area, and
the last few commits touching it. For a bug-shaped goal this is the start of the diagnosis.

**When the goal changes what a person sees** (a new feature always does, unless its words say it is
for debugging or agents only), shoot the surfaces it names as they are now, into
`<main checkout>/.claude/tickets/T<n>-before/`, with the project's visual tools, and write down
what is wrong with them as a designer would: alignment, colour, labels, spacing, hierarchy. A
surface that does not exist yet has no shots: its list is, per state, what the screen shows, where
a person starts the flow, and every path to its end. That list goes in chat before the first edit
and becomes the plan's `## What a person sees`. It is the definition of done a passing test cannot
fake.
