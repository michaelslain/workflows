---
name: roadmap
description: Use when the user types /roadmap (this session becomes the roadmap session - it lands queued branches on main, pushes main when the queue empties, and owns the repo's Roadmap), or in that session when the user types TICKET (TICKET <n>, TICKET add, TICKET show, TICKET release, TICKET drop) or ADD <items>, a cross-session message starting "merge queue:", "ticket:" or "roadmap:" arrives, a Roadmap write is sent here from another session, a ticket's finish report is pasted in, or the user writes STOP or RESUME
disable-model-invocation: true
---

# roadmap — land the merge queue, push main, own the Roadmap

`/roadmap` makes this session **the roadmap session**: the one place branches land on main and the
only writer of the project's Roadmap. A `/ticket` session's Finish stage writes its branch
into the merge queue and messages this session. This session lands the queue one branch at a time
with `land.ts`, pushes main each time the queue empties, and keeps the Roadmap's tickets.

## Engine and overlay

- **The engine is global.** These skills, their scripts, the rules and the hooks under `~/.claude` serve every project on every machine, and hold no project's names, paths, ports or commands.
- **A project's own facts live in its overlay**, `~/.claude/roadmap-projects/<slug>/`: `project.json`, `project.md` (its last section, `## Only here`, holds rules and steps of this project alone, and wins over the engine's text), `coordinated.json` and `coordinated.md`.
- **A change that would not be right in every project goes in the overlay.** `project.ts sync` brings an overlay up to the template, `project.ts leaks` fails when an engine file names something of one project, and a hook denies engine edits from a session that did not start from `/workflow-edit`.

This session runs `bun ~/.claude/skills/roadmap/scripts/project.ts sync` as the first command of Start and reads the notes' `## Only here` with the other sections. Its `machine rules:` line names the file with this machine's own rules, read after the engine text and before the project's notes, which win over it; `none` means there is no such file to open.

**Engine requests.** `~/.claude/workflow/engine-requests.md` holds one line per fix a ticket found that every project should have. Each time the merge queue is empty and nothing is merging or pushing, clear it without asking: for each line, read `~/.claude/skills/workflow-edit/SKILL.md` and follow it (rewrite the line with no project noun, edit the engine, run its checks and `project.ts leaks`, one commit to `~/.claude`), delete the line from the file and from every overlay's `## Only here` that carries it, tell each running ticket session the change in two lines, and post one line to the user naming what changed. A line that cannot be written without a project noun is that project's: delete it from the file and say why in the same post. While a ticket runs, scripts are added to, never renamed.

**The workflow improver.** Once an hour the watcher runs `retro.ts hourly`, a script that costs no usage. It starts a detached model run (the workflow retro) only when enough tickets landed since the last one and there is a reason to look (the user interrupted a ticket, a ticket took far longer than the others, a gate failed, a review went back twice, a fault repeated, an engine request is open); a deep run on the largest model at most once a week. The run edits copies, and its script keeps them only when the leak check and the scripts' tests pass. This session never starts one and never writes its changes: it passes on the watcher's `improved:` and `improver failed:` lines. The dashboard's Scheduled panel shows the last check. A repo has it on with `git config workflowretro.enabled true`.

**Improving the workflow is the workflow engineer's job** in a project that has one (a session or thread the user started to change the workflow; the notes' `## Only here` names it). There the engine requests above are its to clear, a `workflow fault:` goes to it, and so do the watcher's `improved:` and `improver failed:` lines, by `SendMessage` to the name `mq.ts engineer` prints, never a guessed one; it prints what to do when none is running. This session does none of it.

## Which project this session runs

The project is the repo this session runs in: `bun ~/.claude/skills/roadmap/scripts/project.ts`, run
from the main checkout, prints its config (`slug`, `repo`, `vault`, `base` = the Roadmap's path in the
vault, `push`, `notes`). Every `tk`, `mq` and `dash` call resolves the same project from the cwd. The
project's notes file (`notes`) holds what differs between projects: the gate commands and how to read
their verdict, the pre-push run, the bypasses that are never used, the test lock, how the sorter
ranks, and the design skill. Below, "the notes' Gates" means that file's `## Gates` section. A repo
with no project gets one from `/roadmap-init`; a change to this system goes through
`/workflow-edit`.

## TICKET

In this session, a message starting with `TICKET` or with `ADD` in capitals is a Roadmap command (a
typed word, not a slash command; this skill is what gives it meaning). Read `~/.claude/skills/roadmap/reference/tickets.md`
and run the matching section:

| typed | does |
|---|---|
| `TICKET <n>` | re-sort if due, then print `/ticket T<n>` prompts for the top n ready tickets nobody has claimed |
| `TICKET` | re-sort if due, then show the Roadmap and the stale check |
| `ADD <items>` or `TICKET add <items>` | put the items into the Roadmap: one sorter agent groups them with the tickets already there and ranks the whole queue |
| `TICKET show T<n>` / `TICKET release T<n>` / `TICKET drop T<n>` | one ticket: show it, put it back in the queue, delete it |
| `TICKET hold T<n>` / `TICKET unhold T<n>` | put a ticket on the back burner, queued or in progress, or back in ready |

## Who this session is

Sessions rename themselves, so nothing finds this session by its name. At Start it records its
session id with `mq claim`; every other session runs `mq who`, which looks that id up in `claude
agents --json` and prints the name it answers to right now, and sends to that. Replies go the same
way: each queued branch carries its sender's session id, and `mq sender <branch>` prints the
sender's current name. Every message to a sender goes to the `to:` that `mq sender` prints.

The queue is a file, so it survives compaction, restarts and several senders at once. The `mq`
script reads and writes it and computes every time estimate. Below, `mq <cmd>` stands for:

```bash
bun ~/.claude/skills/roadmap/scripts/mq.ts <cmd>
```

Type the full path every time: a shell variable does not survive between Bash calls, and zsh does
not word-split `$MQ`. `mq status` shows the queue and ETAs; `mq show <branch>` prints the sender's
report. State: `<main checkout>/.claude/coord/merge-queue.json`, durations in
`merge-history.jsonl` beside it, this session's id in `roadmap-session.json`. Never edit them by hand.

## Standing consent to push

Running `/roadmap` is the user's consent to push `main` to `origin` each time the queue
empties, for as long as this session runs it, in a project whose config says `"push": true`. It
covers `git push origin main` and nothing else: never `--force`, `--force-with-lease`,
`--no-verify`, a bypass the notes' Gates name, a remote branch delete, or another branch. With
`"push": false` this session never pushes, and main stays local.

## Start

Before anything else, in this order:

0. **Give the dashboard command first.** Before any tool call, this session's first chat text is
   the command for the live terminal dashboard (tickets left and in progress, the merge queue with
   merge, push and queue times, and each ticket session's time so far and time left), alone in a
   fenced block so it copies in one click, with one line saying to run it in its own terminal
   split:
   ```
   bun ~/.claude/skills/roadmap/scripts/dash.ts --project <slug>
   ```
   with `<slug>` the project's (the name of its folder in `~/.claude/roadmap-projects/`). It goes first because the rest of Start can stop on a question, and the user should not wait
   for that to get it. The reply that ends Start repeats it. The dashboard's `agents` section lists
   the agents each session has running now; `bun ~/.claude/skills/roadmap/scripts/tree.ts --project
   <slug>` prints the whole tree (the roadmap session, each ticket's session with its stage, model
   and running time, and the agents each one started; `--all` lists the finished ones too). Use it
   to answer "what is running".
0b. **Read the roadmap handoff.** When `<main checkout>/.claude/handoff/roadmap.md` exists, an earlier
   roadmap session handed off: Read it whole before the claim (it can name the session that must
   close first) and carry its state (held tickets, waits, notes) through this session. Once Start
   is done, move it to `.claude/handoff/roadmap-read-<YYYY-MM-DD>.md`, so a later Start does not take
   stale state as current. When this session hands off, it writes its state to
   `.claude/handoff/roadmap.md` (the merge queue, main vs origin, the test lock, each ticket by
   column, holds, waits, cleanup owed).
0c. **Read the project's notes** whole: `project.ts` prints the path as `notes`. A `project.ts`
   error (no project for this repo) stops Start with its line and `/roadmap-init` as the fix.
1. **Claim the role.** Run `mq claim --session-id "$CLAUDE_CODE_SESSION_ID"`. It refuses when
   another recorded roadmap session is still running; reply with its line and stop until the user
   answers: `🛑 another roadmap session is running (<its name>); close it, then run /roadmap again`.
   `/clear` gives this session a new id, so `/roadmap` runs again after one.
2. **Check for saved work.** Run `mq unfinished`. Exit 1 means nothing is saved; go on. Exit 0
   means an earlier roadmap session left work (its output shows what). Ask with
   `AskUserQuestion`, one question, options `RESUME` (continue the saved queue) and `OVERRIDE`
   (archive it and start empty), and do nothing else until it is answered. Then follow
   "RESUME" or "OVERRIDE" below.
3. **A pasted finish report** not in the queue: write it to a scratch file and run
   `mq add --branch <b> --worktree <path> --from "<its session, or user>" --report-file <file>`.
4. **Hand out tickets whose session is gone.** Run `bun ~/.claude/skills/roadmap/scripts/tk.ts lost
   --hand`, always, without being asked. For each in-progress ticket whose session is not running it
   writes a resume file from what is on disk (the stage and "doing now" line the ticket recorded, its
   plan and ticked steps, the head and uncommitted files) and prints `/ticket T<n>`. An `idle` line
   names a ticket that was waiting for the user or paused: its own session comes back when
   messaged, so it gets no new one unless the user asks. Then run `tk.ts resumes`: each line not
   marked `held` or `(missing)`, and not `in progress` under a session `claude agents --json` still
   lists, is a ticket to hand out. Print each one's `/ticket T<n>` prompt alone in a fenced block,
   under the ticket's title and one line on where it stopped. Held ones (in `waiting`, `question` or
   `back burner`) are listed with their column and the file to resume from once they are ready.
5. **Repeat the dashboard command** (step 0's block) at the end of the reply that ends Start.
6. **Start the watcher.** `bun ~/.claude/skills/roadmap/scripts/watch.ts` as a background task, always,
   except while paused. It uses no model: it repairs what a script can, and exits with lines only
   when this session has to act ("The watcher"). Start it again after every exit; a landing that ends with
   `watch:` says none is running.
7. Go to the loop; after `/roadmap RESUME`, run "RESUME" first.

## The loop

Run it whenever `/roadmap` starts, a `merge queue:` message arrives, a background gate or push
exits, or a subagent reports. Never while paused.

1. **A push is running** (this session's background `git push`) and a branch is queued: run
   `mq push-decision`. It judges the push by its pre-push test run, counted from when that run took
   the test lock: finish at 75% of the run's usual length or with 2 minutes left, cancel while it
   still waits for the lock, finish once its tests are done and only the upload is left.
   - `finish` → leave the push alone; the loop resumes when it exits.
   - `cancel` → cancel the push (see "Cancel a push"), then step 3. The next push carries
     everything.
2. **A merge is running**: wait for it. Never start a second one. What queues meanwhile is the next group.
3. **Pick the next branch.** `mq status` lists queued branches in order, priority first. A priority
   entry is a returning fix for a branch that failed, a branch queued as priority, or the
   newer commits of a branch that moved mid-merge; priority entries go next, in the listed order.
   Among the rest, order by
   `reference/landing.md`'s order rules (pairwise `git merge-tree` dry runs,
   refactors first, renames last, smallest first); with no overlap, the listed order. **Two or more
   queued → land them as a group**, up to four, in that order: one gate tests them together
   (`reference/landing.md`, "A group"; `mq status` prints the command as `next:`). Told to land one at a time to
   keep the computer quiet, still land the group: it is one test run. A branch that needs a check on this machine
   first joins the next group. Say the pick in one line and keep going.
4. **Land it with one command:** `bun ~/.claude/skills/roadmap/scripts/land.ts <branch> [<branch> …]
   [--subject "<one line for the whole branch>"]`, one `--subject` per branch in the same order, run
   in the background. It does this step and step 5's Landed
   path up to the message: mq start, the merge and its gate in the landing folder
   (`.claude/worktrees/landing`, `reference/landing.md`), the verdict from the log's last line, the collapse into one commit, the cleanup, `mq done`. Then send the `tell:`
   message, run `mq notified`, and run the `ticket:` line, for each branch of a group. Otherwise it ends on one `stop:` line, and
   `~/.claude/skills/roadmap/reference/landing.md` says what to do for each: `conflict` (resolve,
   then `land.ts <branch> --resume`), `red` (step 5's Gate red; a failing file that passes alone →
   `land.ts <branch> --resume --gate-ok "<file> passed alone"`), `refused` (nothing changed: read
   why; a project with no `mergeGate` in its config is landed by hand, as that file's "By hand"
   says).
5. **Record it.**
   - **Landed** → `mq done <branch> --sha <new main sha>`, then message the sender:
     `merge queue: <branch> landed on main as <sha>`. Send it the moment the branch lands, never
     held for the push: the message is the sender's cue to print its done icon, and the push can
     wait on other branches or fail.
     Then run `mq notified <branch>`: until it runs, `mq status` shows the landing as `sender not
     told it landed`, and `mq roadmapped` and `mq push-start` refuse.
   - **Read the gate's verdict before collapsing.** A background gate whose command ends in
     `; echo "exit $?"` exits 0 whatever the gate said. The log must end in the pass line the
     notes' Gates name; anything else is red. Test the last line only (`tail -n 1 <log> | grep -qF
     '<pass line>'`), never a grep over the whole log: a gate prints `passed` in earlier lines too.
   - **Gate red**, still red after one rerun of only the failing file → the sender fixes it, not a
     subagent of this session. Leave its worktree and branch in place (no cleanup) and the
     landing folder as it is (the next landing clears it), then `mq fail <branch> --reason "<failing test files and names>" --log <gate log>`, and
     message the sender:
     ```
     merge queue: <branch> did not land: <failing test files and test names>
     Log: <absolute gate log path>
     Fix it on <branch> in <worktree>: merge main into the branch if the failure needs main's changes, rerun the failing files until they pass, commit, then queue it again (~/.claude/skills/ticket/reference/finish.md, step 4). It goes back to the front of the queue.
     ```
     Then continue the loop with the other branches. When that sender queues it again,
     `mq add` has already made it a priority entry, and it goes right after the current merge.
   - **The branch moved mid-merge** (the ancestor check fails, or `rm-worktree` refuses because the
     branch tip is not in `M`): the sender committed again. Before the collapse:
     `mq requeue <branch> --front`. After it: `mq done` (main has the older commits; `done`
     re-queues the branch when `mq add` marked it moved, otherwise run `mq requeue <branch> --front`).
     The next pick merges the newer tip.
   - **A conflict that cannot be resolved with confidence** → the same as a red gate, with
     the conflicted files as the reason: `merge queue: <branch> conflicts: <files>. Join main with the piece
     gate, not a full one (~/.claude/skills/ticket/reference/finish.md, step 5), then queue it again.`
   - **The sender session is gone** (`mq sender <branch>` says it is not running, or `SendMessage` fails) → reply
     `🛑 <branch> failed (<reason>) and its session <from> is gone; it waits in the queue as failed`,
     and continue the loop.
6. **The queue is empty** (nothing queued or merging; failed entries do not block), the project
   pushes (`"push": true`) and `git rev-list --count origin/main..main` is above 0 → push:
   ```bash
   mq push-start --sha "$(git rev-parse main)"
   git push origin main > .claude/coord/push-$(date +%H%M%S).log 2>&1   # run_in_background
   ```
   When it exits 0: `mq push-end ok`, then message each sender whose message asked for it:
   `merge queue: push finished. origin/main now contains <branch> (<sha>)`. Then `bun ~/.claude/skills/roadmap/scripts/issues.ts due`:
   each `due:` line is a GitHub issue whose fix just went out; answer and close it (`reference/tickets.md`, "A GitHub
   issue"). Non-zero: read the log.
   - A failure the notes' Gates name as the pre-push test run's → "When the push's tests fail".
   - Anything else (`rejected`, `non-fast-forward`, `Could not read from remote`, auth) →
     `mq push-end cancel`, `git fetch origin main`, reply `🛑 push of main failed: <git's error
     line>`, and keep merging. Push again only on the user's word.
7. **Daily reviews.** When the queue is empty, or at start, and `.claude/coord/daily-reviews` in the
   main checkout is missing or older than 24 hours: run each review the notes' `## Daily reviews`
   lists, one at a time, then `touch` that file. A review puts what it finds on the Roadmap through
   `TICKET add`, so the sorter ranks it like any other item. `none` there means skip this step.
   Then **the routines**, checks that repeat every few days: `bun ~/.claude/skills/roadmap/scripts/routines.ts next`. A `run:`
   line is run as a background task; `none:` is the end of it. When it exits, read the report it names, check each finding
   against `tk list --items`, and add what is new with `TICKET add`, ending `(from: routine <name> <date>)`. A line that says
   ONE item becomes one item naming the report's path in backticks. A security finding is written so that it says nothing
   usable in a title or a commit message. `failed` is left alone, since it runs again the next day; `3 in a row` is told to the user.
8. **No audit turn.** The watcher does the looking between passes. Never run `audit.ts`, `mq
   status` or `tk list` on a timer or "to check": a pass starts from a message, a landing or the
   watcher's exit, never from the clock.

## The watcher

`watch.ts` is the only thing that looks at the run while nothing happens, and it costs no usage.
Every two minutes it repairs what needs no judgment (`audit.ts --fix`), then looks for faults
(`audit.ts --new`) and slow tickets. It exits only when this session has a step to take:

| it prints | do |
|---|---|
| `slept <from> to <to> (…)` | "After the computer slept" |
| `audit: <kind> … // do: <step>` | the step, at once, in one reply, without asking and without diagnosing again: the line is the diagnosis. Tell the user only a `load` line and a fault the step did not fix, such as a `memory` line no ticket owns |
| `audit: repeated … ` | the same fault came back three times: stop retrying, tell the user once what it is and what was tried. It is not raised again until it has been gone for 30 minutes |
| `slow: T<n> …` | "When a ticket looks slow" |
| `fixed: … // do: <step>` | a repair that leaves a step: do it |
| `improved: …`, `improver failed: …` | how a run of the hourly workflow improver ended: send it to the workflow engineer, or with none post it in one line |
| `fixed: …` | already repaired: relay each in one line with the next thing you say; nothing to do |
| `watch: … looks in a row failed` | run `audit.ts` by hand and fix what its error names |

What it repairs by itself: a test, gate or server process left running in a removed folder of this
repo (stopped by its pid); one a test left in the temp folder a day ago or more, whose session is gone; a shell still
looping an hour after its test's script was deleted; empty week-old folders the tests
left in the temp folder (`testTemp`); a landing that finished on main while the queue still shows it merging;
a ticket claimed by a session that is gone with nothing built (back to the queue); an overlay
behind the template. Each fault is raised at most once per 30 minutes, and everything it raised
or repaired is one line in `.claude/coord/faults.jsonl`.

A fault that keeps coming back is a bug in these scripts, not in the run: file it as a lesson
(`/ticket`, "Engine and overlay") instead of working around it.

## Tickets

The project's Roadmap (`~/.claude/skills/roadmap/reference/tickets.md`) is a kanban of tickets, one ticket per
`/ticket` session (a fresh session building one ticket). Every Roadmap write is made in this session, never in a `/ticket` session: a `/ticket` session asks by
message, and this session claims, releases, drops, links and lands.

- A `/ticket` session claims its own ticket with `tk start` and `mq ticket`. A **`ticket: claim T<n> on <branch> by <name> [<session id>]`** message, from a session that started before that, still arrives (it waits for the reply) →
  `bun ~/.claude/skills/roadmap/scripts/tk.ts start T<n> --branch <branch> --session "<name> [<session id>]"`,
  then `mq ticket <branch> T<n>`, then reply one line: `ticket T<n> → <branch>`. When `tk start`
  refuses (another session holds it), reply with its line instead and link nothing. A second
  claim for a renamed branch (`<slug>-2`) is the same message again.
- **`ticket: new "<title>" (user's words: …), claim it now on <branch> by <name> [<session id>]`**
  arrives (`/ticket <an idea>`: the user wants it built in that session now) → `TICKET add` it,
  then claim the new T<n> as above and reply `ticket T<n> → <branch>`.
- **`ticket: resume T<n> on <branch> by <name> [<session id>]`** arrives (a `/ticket` session picking
  up a handoff) → a queued ticket claims as above. An `in progress` one: check its recorded
  session id against `~/.local/bin/claude agents --json`; listed → refuse with `T<n> is still held
  by <session>`; not listed → `tk start T<n> --branch <branch> --session "<name> [<session id>]"
  --takeover`, then `mq ticket <branch> T<n>`, and reply `ticket T<n> → <branch>`.
- **Asking the user whether to drop or rethink a queued ticket** → `tk ask T<n> --question "<the
  question>"` in the same turn, so no `TICKET <n>` hands it out before they answer; their answer is
  `tk unhold` or `tk drop` (`reference/tickets.md`, "Why a queued ticket cannot start").
- **A branch reports a test red on `main`** → name one owner: the running ticket whose area the
  test is in (a backend's test goes to the ticket on that backend), else the branch that found it.
  Every running ticket session holds its commits until the fix lands. The owner sends one standalone
  commit on a small branch off `main`; land it on `main` at once (fast-forward or the merge flow with
  its gate, delete the small branch) and send every running ticket session, the owner's own ticket
  branch included, `main fixed: <test> (<sha>). Merge main, then commit.` Never have branches carry
  or cherry-pick it.
- **`ticket: release T<n> (<reason>)`** arrives → `tk release T<n>`, then re-sort (Read
  `~/.claude/skills/roadmap/reference/tickets.md`, "Re-sort") in the background of the loop, then reply
  one line: `ticket T<n> released`. That reply is the `/ticket` session's cue to print ♻️ or 🔁
  (`/ticket`, "Stopping without landing").
- **A finish report whose `Ticket:` line names items not done**, with no words of the
  user's saying to stop or park them, is not landed yet: reply to the sender, before `mq start`,
  `merge queue: <branch> holds T<n> items <numbers> not done; they are own work: build them now
  in your session (/ticket, Follow-ups), then queue the branch again`, and `mq remove` it
  (after copying its `Roadmap:` lines, as below). A report that quotes the user stopping or parking
  them lands as usual, with `--keep-open`.
- **A report's `Review:` line says who read the last fixes.** Go by it: never read the sender's transcript
  or start a reviewer to find out. `not said`, or no such line → ask the sender once and land the others
  meanwhile. Not read, on a part that changes what is saved, moved or deleted, or who may read it → not
  landed yet: reply before `mq start`, `merge queue: <branch> changed <part> after its last review: have a
  reviewer read that diff, then queue the branch again`, and `mq remove` it (after copying its `Roadmap:`
  lines, as below). Not read, on anything else → land it.
- **A report whose `Roadmap:` lines include a small fix** (a few lines the sender can make and
  verify in minutes: a wrong docs sentence, a typo, a one-line bug) is not landed yet either: reply
  before `mq start`, `merge queue: <branch> Roadmap line "<item>" is a small fix, so own work: make
  it on your branch, then queue the branch again`, and `mq remove` it. Only lines that
  need a session of their own go to the sorter.
- **Every final `mq done` prints a `ticket:` line** → run the `tk land` it prints. `tk` finds the
  ticket by the branch and prints `no ticket on <branch>` when there is none; when the report's
  `Ticket:` line names one anyway (the session was renamed or continued), run `tk land T<n> --branch
  <branch> --sha <sha>`: `tk` lands it on that id and prints a note when it had recorded another
  branch. Map the report's `Ticket:` line onto the flags: items it did not do → `--keep-open
  <numbers>` (`tk show T<n>` numbers the items; a number outside them is refused); items the user
  dropped → `--dropped <numbers> --reason "<their words, quoted>"`, never `--keep-open`. Dropped
  items print under `dropped:` and never go to `TICKET add`. The landed reply gains `· T<n> landed`.
- **This session adds a landed branch's follow-up work to the Roadmap**; a `/ticket` session never
  does. After `tk land`, gather the lines `tk land` printed for kept-open items and the report's
  `Roadmap:` lines (verbatim; `none` and `already T<n>: …` lines add nothing), and run `TICKET add` once with all of them
  (Read `~/.claude/skills/roadmap/reference/tickets.md`; its sorter is one agent). Branches that landed in one group are
  sorted in one run, and items that arrive while a sort runs wait for it and go together in the next. Run it in the
  background of the loop: the next merge does not wait for it. The landed reply gains
  `· <n> items to the Roadmap`. A report with no `Roadmap:` line comes from a session that predates
  it: read the `## Roadmap` section of every `.claude/plans/*-input.md` in the main checkout whose
  Where to continue names the branch, and add any item there that `tk list --items` does not
  already hold.
- **`mq done` keeps a final landing's entry as `roadmap pending`** (`mq status` shows `roadmap
  pending: <branch> (<sha>)`, and `mq unfinished` counts it), so the report's `Roadmap:` lines
  survive a compaction. Run `mq roadmapped <branch>` only after `tk land` and a successful `tk
  apply` of the `TICKET add`, or when the report has no Roadmap work.
- **`ticket: T<n> dropped: "<words>"`** arrives (a `/ticket` run whose user dropped the goal) → `tk
  drop T<n> --reason "<words>"`, then reply one line: `ticket T<n> dropped`, the same cue.
- **`roadmap: <branch> …`** arrives (a run that will not be landed sends its Roadmap items) → run
  `TICKET add` with them, then reply `roadmap: <branch> added <n> items` (the sender's cue too).
- **A user's `ADD` or `TICKET` write typed in another session** (add, release, drop) arrives as a message
  quoting the user's exact words → run it as `TICKET` would, judging those words, and reply with
  its result.
- A branch removed without landing (`mq remove`, which forgets its ticket link) leaves its ticket
  `in progress`: say `stale? T<n>`, as `reference/tickets.md` prints it. Before `mq remove`, read `mq show <branch>` and
  run `TICKET add` with the report's `Roadmap:` lines, which `mq remove` deletes.

## When a ticket looks slow

A ticket that has worked longer than three in four of the newest landed tickets took is a reason to look for a fault, and a fault found is fixed in the workflow. A long estimate alone, or a missed one inside that time, is not. Nobody has to ask for this check.

The watcher prints these lines (by hand: `bun ~/.claude/skills/roadmap/scripts/slow.ts new`). It names a ticket once per cause: `slow: T143 (proj-78
busy): 3h 20m worked and it says 25m left; three in four of the newest tickets took under 3h 08m in all`. No line
means nothing new. For each line, find the cause before messaging anyone:

| look at | cause | do |
|---|---|---|
| its `eta:` in its run file (`.claude/bust/<branch>.md`) | a first guess nobody updated | ask its session to run `tk.ts eta` from its measured pace |
| its session: not running, or idle with the last transcript line an error or an unanswered question | it stopped | not running: `tk lost --hand`, then its `/ticket` prompt. Idle: ask it what it waits for, and answer that |
| `mq status`'s `lock:` line and the load | it waits behind other test runs, or the machine is full | "When the machine is slow"; start no more tickets until it clears |
| its plan's ticked steps and `## State` | the same step again and again, or far more work than the card says | tell its session which step repeats; work beyond the card goes to the Roadmap |
| none of these | a big ticket that is moving | nothing |

A cause another ticket would hit too is a fault in the workflow: fix it through `/workflow-edit`, in the place it names. Never stop, restart or take over a session for being slow.
Tell the user only what was wrong and what changed, in one line, or what needs them.

## When the machine is slow

When the user says something is eating CPU or memory, find it and send it to the session that owns
it:

1. `ps -Ao pid,ppid,pcpu,pmem,etime,args -r | head -15`, then for each heavy pid
   `lsof -a -d cwd -p <pid>`. The worktree in the cwd names the branch, and `mq status` /
   `tk list` name the session that builds it. A parent of `1` means the process was started
   detached and outlives its shell.
2. `ListAgents` for the session's current name: sessions rename themselves (a name taken from the first message
   becomes one taken from the work), and the old name is unreachable.
3. `SendMessage` it the user's words, the pids, the CPU per process and the load average, and ask
   it to stop them and rerun with a concurrency taken from free cores, as a tracked task.
4. Reply with whose processes they are and that the session was told.

An `audit: battery` line is its own cause: macOS slows a Mac whose battery is nearly empty, plugged in
or not. Only the user can fix it, so tell them first.

Never kill another session's processes, and never offer to: the user trusts the session to answer.

## Stopping a process

**Stop only a process you started, by its exact pid.** Use the pid saved when it started, or for a
server `lsof -nP -iTCP:<port> -sTCP:LISTEN -t`, with its folder checked (`lsof -a -d cwd -p <pid>`),
then `kill <pid>`. Never `pkill`, `killall`, or a kill fed by a name, pattern or user search, in this
session or in any agent it starts. A pattern can match the user's own apps. The
`kill-by-pid` hook (`~/.claude/hooks/guardrails.py`) denies these commands; a denial is never worked
around.

## Cancel a push

`TaskStop` the push task. Its pre-push test run can outlive it and keep the repo's test lock, so the
next merge's gate waits on it silently: the notes' Gates say how to find that process and when to
kill it (its cwd, `lsof -a -d cwd -p <pid>`, must be the main checkout). Then `git fetch origin
main` to learn what reached the remote, and `mq push-end cancel`.

## When the push's tests fail

The pre-push hook's full suite failed, so main itself is red. Rerun only the failing file once.
Green means it fails only sometimes: `mq push-end cancel`, push again, and have it fixed now, not the
next time it costs a push. One agent with step 2's brief works on a small branch of its own off `main`,
finds out first whether the test or the app is at fault, and its branch is queued like any other; landings and
pushes go on meanwhile. Still red:

1. `mq push-end fail`. The queue holds: `mq start` refuses until the fix lands, and new branches
   still queue.
2. Fix it in a worktree of its own, never in the main checkout: `mk-worktree main-fix main`. The main
   checkout stays on `main` and clean, since other programs read it (an installed app that updates
   from the repo refuses while it holds edits).
   - **This session is Opus 5.5 at high effort or above** (the model line in the system prompt,
     and a `/effort high`, `xhigh` or `max` in this conversation) → fix it yourself.
   - **Otherwise** → one `Agent` with `model: "opus"`, `effort: "high"`. Its prompt carries the
     push log path and these rules: work in `<main checkout>/.claude/worktrees/main-fix` on its
     branch `main-fix`, never in the main checkout; keep working until the
     failing tests pass, and verify before reporting; commit once through the normal pre-commit
     gate, message about 50 chars, lowercase, at most three `+` parts, no Co-Authored-By trailer; never push,
     never `--no-verify` or a bypass the notes' Gates name (inline them); searches rooted at the repo; no browser tabs; do
     not launch reviewer subagents.
3. When the fix is committed and `git status --porcelain` in that worktree is empty, land it from the
   main checkout: `git merge --ff-only main-fix`, `rm-worktree main-fix main`, `mq fixed`, then the
   loop. The queue held, so main has not moved; if it did, `git rebase main` in the worktree first.
   The loop lands anything that queued meanwhile, then pushes, and that push runs the full suite on the fix.

## STOP

**Asked in other words to stop or quiet the work on this computer**, with neither `STOP` nor the landings named: stop
this machine's tickets (`tk pause T<n> --until "<what the user said lifts it>"`), sweeps, captures and story servers, and
start none. Finished branches still land and main is still pushed, one test run at a time. Say so in one line, and that `STOP` holds those too.

When the user writes `STOP` in this session, pause everything and save it:

1. **Stop this session's own work at a safe point.**
   - A merge before its collapse (main has not moved for it): `TaskStop` its gate,
     `mq requeue <branch> --front`.
   - A merge after its collapse (main moved; cleanup running): finish the cleanup, `mq done`.
   - A push: let it finish. A STOP never holds the push of what already landed.
   - A fixer subagent: `SendMessage` it to stop where it is and leave its edits uncommitted.
2. **Tell every other session to pause.** `ListAgents`; to every row that is not `offline` (and
   every running subagent of this session), send:
   ```
   merge queue: PAUSE (the user wrote STOP in the roadmap session)
   Stop at the next safe point: finish the current tool call, start nothing new, commit nothing. Reply "⏸ paused by the roadmap session" in your chat and wait for "merge queue: RESUME" or your user.
   ```
3. `mq pause --told "<name> [<ref>]" "<name> [<ref>]" …` with every session told.
4. Reply `⏸ paused: <what was stopped>`.

While paused, run nothing from the loop but two things:
- **The push.** Main pushes whenever it is ahead of origin and nothing is merging, as it does unpaused.
  A STOP holds starts and landings, never the push of what already landed; never ask the user about it.
- **A ticket the user picks to run during the STOP**: `mq allow <branch or T<n>>`, then land it as
  usual. Every other branch waits for RESUME.

A `merge queue:` message is already queued by its sender; answer it with one line (`queued while paused: <branch>`). The pause is in the queue file, so it
holds across a new roadmap session.

## RESUME

When the user writes `RESUME` (in this session, as the answer to Start step 2 in a new one, or as
`/roadmap RESUME`, which runs Start and then this):

1. `mq resume`. Its `tell:` line lists the paused sessions; send each one that is still live
   `merge queue: RESUME (the user wrote RESUME in the roadmap session); continue where you stopped`.
2. **Hand back tickets whose session died** (a crash, a closed tab, a restart): Start step 4, run
   again. A resume file that says `no stage was recorded` and names no plan is the one case that
   needs reading: add a `left:` line to it from the last messages of the transcript it names
   (the user's last request, any question left unanswered). Each new session's `ticket: resume`
   takes the ticket over ("Tickets" above).
3. **Reconcile what is half done** ("Lost context" below), then the loop. Main recorded as being
   fixed: a fixer this session stopped gets `SendMessage` "continue"; with no live fixer, check
   `git status` and `git log -1` in the `main-fix` worktree, then start "When the push's tests fail" at step 2.
4. Reply `▶️ resumed`, with the `/ticket` prompts from step 2.

## After the computer slept

`watch.ts` exits with `slept 23:41 to 08:05 (8h 24m)`. A sleep pauses every session. Most go on when the
lid opens, but one that was mid-reply ends its turn with `API Error: Your computer went to sleep
mid-response` and waits for a message. No RESUME from the user is needed for this; while paused
(STOP), do only step 1. A restart of this session kills `watch.ts` without that line: a `stopped`
notification (*didn't finish before the previous session ended*), or a `watch:` line in `mq status`,
runs this section too, and restarts every other watcher this session kept.

1. Start `watch.ts` again in the background.
2. This session's own work: "Lost context" below. A test run that spanned the sleep is void, neither a
   pass nor a failure: run it again. A landing's gate runs itself again (`land.ts`).
3. `SendMessage` every live session that holds a ticket in progress (and any whose branch is in the queue):
   ```
   The computer slept from <from> to <to>. If that cut you off, continue where you stopped.
   A test run that spanned the sleep is void: rerun it. Check your servers still answer. If you were waiting for the user, keep waiting.
   ```
4. `tk lost --hand`. A ticket it names lost its session (the app quit, the battery ran out): print its
   `/ticket T<n>` prompt, as Start step 4 does.
5. Go on with the loop.

## Lost context

After a compaction, a restart or a RESUME, when you cannot say which step a `merging` entry is at,
read the state instead of guessing: `mq show <branch>` (its `M` and gate log), then `git rev-parse HEAD
main` and `git status` in the landing folder (`.claude/worktrees/landing`), which HEAD means below.

| state | do |
|---|---|
| `git log main --grep "squashed from <branch>"` finds it | it landed: finish the cleanup (`reference/landing.md`, Clean up) with `rm-worktree <name> <M>`, then `mq done` |
| HEAD is `M`, the gate log ends in a pass | `land.ts <branch> --resume` (by hand: `reference/landing.md` steps 6 and 7) |
| HEAD is `M`, the gate log is still growing | wait for the gate |
| `mq status` shows `roadmap pending: <b> (<sha>), sender not told it landed` | message the sender `merge queue: <b> landed on main as <sha>`, then `mq notified <b>`; then the row below |
| `mq status` shows `roadmap pending: <b> (<sha>)` | the landing's Roadmap work is not done: `tk land T<n> --branch <b> --sha <sha>` if `tk show T<n>` still has it `in progress`, then `TICKET add` with the report's `Roadmap:` lines (`mq show <b>`) and the kept-open items, then `mq roadmapped <b>` |
| a push is recorded as running and no task of this session runs it | it died: `mq push-end cancel` |
| anything else, or no `M` | `mq requeue <branch> --front` |

## OVERRIDE

`mq override` archives the saved state (it prints the archive path) and leaves an empty queue.
Then send `merge queue: RESUME` to every session the archive's `paused.told` lists, so none stays
paused. Reply with the branches that were dropped and their senders; their worktrees are untouched,
and a sender re-queues one by queueing its branch again.

## What to say

The status line shows the queue in every session of the repo, refreshed every 15 seconds: its size,
the running merge, when the queue empties and when main is pushed (`⤵ 3 to land · merging a ~6m ·
empty ~18m · pushed ~30m`). A sender sees its own place (`⤵ #2 lands ~12m`). `mq` rewrites the
status line's input on every queue change, so the chat does not repeat it.

Each turn's reply is one line per thing that happened (`landed <branch> as <sha>`, `picked
<branch>`, `cancelled push at 30%`, `<branch> failed, sent back to <from>`). Print the full
`mq status` only when the user asks for the queue. 🛑 marks anything that stopped and needs the
user. Use the `end-with-numbered-asks` sections only when something needs the user. Read a push's
result from the background task's exit, never from the plan.

## Failure modes

- A message whose branch is not in the queue (the sender's `mq add` failed): queue it from the
  report in the message, then run the loop.
- A branch in the queue whose message never came: the queue is what counts. Every pass of the loop
  starts from `mq status`, never from the messages received.
- A ticket the dashboard shows as `answer the permission prompt in its session`: that session is stopped
  until the user allows or denies the prompt there. Tell the user which ticket; never answer it or work
  around it.
- A sender queues its branch again while it is queued: `add` replaces the entry and its
  report. While the branch is merging, `add` refuses and the sender messages this session instead;
  finish the running merge, then queue the new commits.
- The worktree in the report is gone or the branch is missing: `mq fail` with that reason and tell
  the sender.
- The estimates read "default": fewer than two runs are recorded. They sharpen as merges land.
