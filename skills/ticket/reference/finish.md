# Finish — commit, docs, the report, the queue

The order is fixed: commit → docs → built → the End report → the user's go-ahead → queue.

## 1. Docs, in the same commit as the code

Every ticket leaves the docs describing what its branch now does.

1. Read `~/.claude/workflow/writing-standard.md` and follow it: present tense
   about what is, no history, no hand-written counts, each fact in the section that owns it.
2. The work list is this branch's diff (`git diff --name-only <base>..HEAD` plus uncommitted
   files), each file mapped to the pages that cite it. Add the repo's `CLAUDE.md` when the change
   touched a command, a convention or a trap, and the index or map when it added a file someone
   would look for there.
3. Read the source, then edit each page: fix what the change made wrong, add what it made new,
   leave accurate passages alone. A new surface with no page gets one, linked from the index.
4. Up to three pages, this session writes them. More, on disjoint pages → one `builder` per page
   (`sonnet`, `high`), each brief carrying step 1's sentence, the page, the sources and "edit only
   your page; do not commit".
5. The docs gate exits 0: the command the project's notes (`project.md`) name, else the one the
   repo's `CLAUDE.md` or `package.json` names. A repo with none has none to run.
6. Nothing to update is a valid result; the report names the mapping that showed it.

## 2. Built

`tk built T<n>`, once the commit's gate has passed and Review is clean. Then leave the change
running to try:

- A visual change: the worktree's visual surface stays up, so the links are live.
- Behaviour only the app shows: start the app from the worktree (no tab opened), on data that
  already holds what the feature needs, drive the flow yourself headless to its end state, and
  leave it there. The user is asked to look at a result, never handed a command to start, a
  setting to turn on or a click script.

Then `tk waits T<n> --for "<what they try>"` with its links.

## 3. The End report

```
**T<n>: <title>**                      (first report of the session only)
- what it is: <one sub-bullet per item: what the user does now and what happens, in product words>
- why: <where it came from and what problem it answers>
- where it stands: <done, or what is left and what happens next>

<headline: one or two plain sentences: what now exists, on branch `<slug>`, N commits ahead of
main, not merged or pushed. Anything that ended red is named here.>

**What you need to know**

- **Changed:** 2–6 sub-bullets in what a person sees or does now, not file names.
- **Review caught:** one sub-bullet per finding that was fixed, in plain words.
- **Docs:** the pages updated, by path, or the mapping that showed none needed.
- **Checks:** one line: gate, slow suites, the look, each with its count. A red one carries its
  reason.
- **Rulings:** a table (ruling | why | cost if wrong), or "none".
- **Roadmap:** every item bound for the Roadmap, one sub-bullet each, `already T<n>` marked, or
  "none".
- **Ticket:** the items not done, by their numbers from `tk show T<n>`, and the items the user
  dropped with their words, or "every item done".
- **Still running:** each server with its port, or "nothing".
- **My mistakes:** only when there was one.

**What I need from you**

1. <each decision, standing on its own, recommendation first>
2. **Land it:** look at the links below; say so when they are right and this session queues the
   branch.

<three-word label>
<bare URL>
```

- Someone who reads only the headline knows what shipped, where, and whether anything is red.
- Every link is bare on its own line under a three-word label, fetched before it is pasted, and
  shows a surface this session shot and judged in this run. Link every story the branch added or
  changed, never a sample.
- Own work that is left is not an ask: it starts right after the report (Follow-ups). Only a
  question the user alone can answer pauses it.
- **After the report**, a question about the result gets an answer, not work nobody asked for; a
  statement of what they want gets built. A defect reported on a link is reproduced on that same
  link, before and after the fix. A visual complaint gets a step they see at a glance. Each change
  goes through Repeat and ends in a short report: what changed, the links again.

## 4. Queue the branch

On the user's go-ahead ("land it", "ship it", "looks good, land"; `priority` when they say it goes
first). No Roadmap in this repo → stop here: the branch stays, committed, and the reply says so.

1. The worktree is committed: `git status --porcelain` shows no tracked change. A status that fails
   is unknown, never clean: say so and stop.
2. From the worktree:
   ```
   bun ~/.claude/skills/roadmap/scripts/finish.ts --name "<this session's name>" \
       [--preview "<url>"] [--not-done "2 3"] [--dropped "5: <their words>"] \
       --review "<who read the last fixes>" --verified "<the verify skills' Say lines>" [--cleanup "<line>"]... [--kept "<line>"] [--priority]
   ```
   `--review` is one line the landing goes by without asking: `every fix read by a reviewer`, or `last
   fixes not read: <files, and what they change>`.
   It builds the report (branch, worktree, lock, merge dry run, ticket, Roadmap items, what still
   runs from the worktree, untracked files), queues it, and prints the message to send and the ✅
   block. One `--cleanup` line per thing this ticket left running or on disk that the script cannot
   see (a server by port and pid, a scratch folder, a port claim). Data the user chose to keep goes
   in `--kept`, with its path and what would reuse it.
3. `SendMessage` the printed text to the printed `send to:`. A `stop:` line is the whole reply, but for one you can clear yourself, such as processes the tests left.
4. **The reply is the ✅ block and nothing else**: no summary, no asks, no closing section. Kill
   nothing and delete nothing: the landing removes the worktree and stops what the report lists.

## 5. When the roadmap session answers

Each message starts `merge queue:`.

| message | what to do |
|---|---|
| `<branch> landed on main as <sha>` | reply `♻️ landed <branch> as <sha>`: this session's work is done and it can be deleted |
| `push finished` | nothing: a GitHub issue the branch fixed is answered and closed by the roadmap session |
| `<branch> did not land: <failing tests>` | read the log path in the message, fix on this branch (merge main in first when the failure needs main's changes), rerun the failing files until they pass, commit, queue again |
| `<branch> conflicts: <files>` | join main (below), queue again |
| `PAUSE` | stop at the next safe point, reply `⏸ paused by the roadmap session`, wait |
| `RESUME` | continue where this session stopped |

**Join main into a finished branch** without a full gate of its own: the landing runs every test on the
branch merged with main as it is by then, and main moves again while a full run here waits its turn.
`git merge --no-commit --no-ff main`, resolve by reading both sides' intent, typecheck, run the tests of
the conflicted files, then commit with the piece gate the notes' Gates name (none named → `git commit`).
Combined logic is read by a reviewer first (`~/.claude/skills/roadmap/reference/landing.md`, "Conflicts").

## Stopping without landing

- **Nothing will land** (a false premise, a diagnosis-only run) → `ticket: release T<n> (<reason>)`.
- **The user dropped the work** → `ticket: T<n> dropped: "<their words>"`.
- **A branch that will not be landed** sends its plan's `## Roadmap` items as `roadmap: <branch>`
  followed by the items, one per line.
- Close once the roadmap session has replied. `♻️ T<n> <released|dropped>` when this session owes
  nothing: no worktree of its own, no commits only on its branch. Otherwise `🔁 T<n>
  <released|dropped>, keep this session: <what is left, and where>`.

## The plan's `## State`, for a handoff

Kept current through the run and brought up to date before `tk handoff`:

```
worktree: <absolute path> (branch <slug>)
head: <sha> <subject>
uncommitted: <none | the files and why>
done: <what works now>
left: <what the next session builds, as definite changes>
traps: <what cost time and how to avoid it>
running: <each server: port, pid, what it shows>
```
