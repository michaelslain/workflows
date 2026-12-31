# /ticket in a cloud thread

`/ticket` follows this file when its session is a cloud thread of a Claude project: `CLAUDE_CODE_REMOTE` is
`true` and `mcp__hearthbot__post_message` exists. It works with the user's computer closed. It replaces the
steps of the other files that need that computer. A path these files write under `~/.claude/skills/` is read and run
under `/tmp/workflows/skills/`, the newest copy, cloned by the starting prompt. The goal, the stages, the follow-ups and
`reference/claude-project.md`'s way of talking to the user stay the same.

The Roadmap, the merge queue and the landing are on the user's computer, and the roadmap thread there runs
them. This session builds, tests what it can, pushes its branch and reports.

## Start

1. `~/.claude/workflow-install.log` is missing or says `FAILED` → this thread runs without the guards: send
   `cloud T<n>: release` with that reason, and stop.
2. Read the brief the starting prompt names. It is the goal file, the project's notes and the place to
   report. No brief, or it cannot be read → tell the coordinator and stop: never build from a title alone.
3. Everything in the brief is private to the user. None of it goes into the repo, a commit, a branch name or
   a pull request; the repo may be public, and a pushed branch is visible at once.
4. The clone this thread starts in is the worktree, and the branch the thread was given is the ticket's branch:
   keep its name. Install the packages with the lockfile's own manager.
5. **The ticket draws, changes or mocks up anything on screen, or may** → before the first mockup or UI edit, read whole
   every file the brief lists under `Read whole before the first UI edit`, the design skill
   (`/tmp/workflows/skills/design-system/SKILL.md`) among them. From then on that skill decides how the UI is designed.
   A thing the app already shows somewhere (a settings file, a list, a menu) is shown with that same component.
6. The roadmap thread claims the ticket. `tk`, `mq`, `mk-worktree`, `finish.ts`, `land.ts` and `project.ts` need
   the Roadmap and are never run here; a step that calls one is left out or is a message below. For `tk stage`, run
   `bun /tmp/workflows/skills/roadmap/scripts/cloud.ts stage T<n> <stage>` from the clone's root as each stage starts, `repeat` when a
   branch comes back: it sends nothing, and `report` carries the times.

## What tells the roadmap thread

A message to the coordinator with `message_coordinator`, asking it to pass the text on word for word to the thread the
brief names under `Roadmap thread`: that thread is on the user's computer, and a cloud thread's own message to it is refused.
Its answers come back the same way. The dashboard shows a cloud ticket only
from these, so each is sent when it becomes true, and nothing else is:

| when | first line, exactly | then |
|---|---|---|
| the plan shows it will take over twice the brief's `Usual time` | `cloud T<n>: eta <minutes of work left>`; otherwise nothing, since each message wakes two threads and the dashboard already shows the usual time | what is left, one line |
| a post is about to ask the user something | the output of `cloud.ts waits` (They try it), sent before the post | nothing |
| they answered and there is work again | `cloud T<n>: working <minutes>` | what is left, one line |
| everything is built, reviewed and pushed | the output of `cloud.ts report` (Finish) | nothing |
| an item needs a file that is only on that computer (a scan, a PDF, a screenshot) | `cloud T<n>: needs` | the file, and what for, one line; it answers with where the file is in the project's files |
| the ticket stops without a branch to land | `cloud T<n>: release` | the reason, one line |

## Build and review

- **Agent types:** `builder` and `reviewer` as offered, `workflow:builder` and `workflow:reviewer` where only
  those are. Neither offered → `general-purpose` with the model the stage file names, its brief starting
  `Read ~/.claude/agents/builder.md (or reviewer.md) and follow it.`
- **Tests:** the quick checks the notes' Gates name, all of them whatever the diff touches; the change's own tests,
  those of the files it touches and of the files that import one of those (`git grep` its name), and those that quote a message
  it reworded; a typecheck. Tests run with the temp folder behind a link and as deep as a Mac's own, since one
  that compares paths, or sits near a size limit, passes here and fails at the landing otherwise:
  `R=/tmp/private/var/folders/00/000000000000000000000000000000/T/run-00; mkdir -p $R && ln -sfn $R /tmp/t`
  once, then `TMPDIR=/tmp/t` in front of each test command. The project's full gate
  runs at the landing, on the machine or CI it is written for. A test that fails here is run on `origin/main` in
  this same container too: failing there as well, it is this container's, named in the report and left alone.
- **What this container hides from a test.** It runs as root, which opens any file whatever its mode. A change to who may read or
  write what, or to what happens when a file or folder cannot be opened → run its tests once more as an ordinary user before the
  review: `su nobody -s /bin/sh -c '<command>'`, with a `HOME` and a `TMPDIR` that user owns. Its clock is in UTC, as a test
  runner's often is, while on a person's computer the programs a test starts use local time. A change that writes or compares dates → run its tests
  once more in a zone where it is another day, `TZ` unset, then set the zone back: `[ $(date -u +%H) -lt 12 ] && z=GMT+12 || z=GMT-14;
  ln -sfn /usr/share/zoneinfo/Etc/$z /etc/localtime`, and after the tests `ln -sfn /usr/share/zoneinfo/Etc/UTC /etc/localtime`. A test that skips itself here (only on
  a Mac, not as root, a program that is missing) or is in a slow suite the landing's gate leaves to the push has not passed. Find
  those that check what this branch changes, also in files it did not edit, read each against the change, its fixtures included, and end
  `--verified` with `not run here: <test files>`, or `none`; `report` refuses words such as "macOS". The roadmap thread runs those first.
- **A test never starts the real app or agent a feature launches, puts a notification or window on the screen, or writes
  under the real home folder**: use a stub on its path and a temporary home. It stops every process it starts, in its cleanup, so also when it fails: `report` refuses while one
  runs on. What is not installed here may be on the user's computer, where the landing's tests would start it.
- **Verify skills:** `bun /tmp/workflows/skills/roadmap/scripts/verify.ts --brief <the brief>`. The project's own are sections
  of the brief, `# Verify skill: <name>`; the rest are files under `/tmp/workflows/skills/ticket/verify/`.
- **The product page, the security page and the idea's pages** are sections of the brief too. The security reviewer's brief
  gets the text of the security page, since a reviewer cannot open what it is not given.
- **There is no test lock and no other ticket here.** A heavy step still runs through
  `heavy.ts`, because the guard refuses it otherwise; one at a time.
- **Look at every visual change here**, as the Review stage says, with the container's Chromium.
  Once, before the first look: `export CHROME=$(bun /tmp/workflows/skills/roadmap/scripts/cloud.ts chrome)`.
- **What only the user's computer has** (the desktop app, a signed-in account, their files) is not faked: the report
  names what was not checked, and a ticket that is mostly that is released with this reason. When the user's words name
  something of theirs on it (their vault, their own skills), ask for it with `needs`; never guess at what it holds.

## They try it

Before every post that asks the user for something, commit and push the branch, run this, send what it prints, and only then
post. That order puts the ticket under "Waiting for you" on the dashboard by the time they read the question, with a link: the
roadmap thread opens the branch on the user's computer from this message.

```bash
bun /tmp/workflows/skills/roadmap/scripts/cloud.ts waits T<n> --brief <the brief> --for "<what they do, one line>"
```

- **It shows UI, mockups included** → `--read "<the design files, as the brief lists them>"`, naming only what was read whole in
  this session, `--uses "<components>"` for a build, and `--looked "at <w>x<h> and <w>x<h>: lines …, alignment …, contrast …,
  hierarchy …"`, and `--shows "<the ids of the stories they judge, from the story index>"`, or the page and how to reach it where
  the project has no stories; mockups add `--design` and `matches …`.
- **A question with nothing to look at** → `--question`. **Nothing on screen changed**, but only they can judge it → `--judge "<what>"`.
- **A link that opens outside this container** → `--link "<url> <words>"`.

What it refuses is fixed first, and nothing is posted until it prints the message. `report` runs the same UI check.

A server here is not reachable from the user's computer. The ready-to-try post carries pictures: the
frames of each story the change affects, before and after, at a size readable on a phone, attached to the post.
Its last line asks whether it looks right. The link to open it on their computer is on the dashboard, from the `waits` message.
They ask for it again, or the branch changed since → push, then send the roadmap thread `cloud T<n>: try` with `from: <branch>`
and `shows: <the same>`; it answers with a link to post.

## Finish

1. Commit as `reference/build.md` says. The clone has no commit gate installed, so the checks above are run
   before the commit, by hand. A last fix to what is saved, moved or deleted, or to who may read or write it, is read
   by a reviewer first, however small: unread, the branch is sent back.
2. `git push -u origin <branch>`: this branch only, never `main`, never a pull request.
3. `bun /tmp/workflows/skills/roadmap/scripts/cloud.ts report T<n> --brief <the brief>`, with `--read` and `--uses` when it changes UI, `--findings <how many faults the reviews found that you fixed, 0 included>`, and `--review`, `--verified`, `--not-done` and `--dropped` as
   `reference/finish.md` says. It refuses uncommitted or unpushed work, and a `--review` that names something unread without
   `--unread-ok "<why that changes nothing saved, moved or deleted, nor who may read or write it>"`. Conflicts with main are resolved here first:
   merge `origin/main` in, run the tests again, push, report again.
4. Send what it prints, word for word; a second report is the script's output too, never written by hand.
5. **Did not land** arrives as a message with the failing tests → fix here, push, report again. **Landed** →
   post the landed line and resolve the thread, as `reference/claude-project.md` says.

Nobody answering for a while is usual: the user's computer is closed, and the branch lands when it opens. Say so
once in the thread and wait; never land it another way.

Source: `~/.claude/skills/roadmap/scripts/cloud.ts`
