---
name: ticket
description: Use when the user types /ticket T<n> to build one Roadmap ticket, or /ticket <an idea> to build something now - one pipeline from the goal to a branch ready to land (start, checks, brainstorm, plan, build, review, finish), in a repo with or without a Roadmap
argument-hint: "T<n> | <an idea to build now> | <a plan or handoff file to continue>"
disable-model-invocation: true
---

# ticket — build one thing, from its goal to a branch ready to land

One session builds one ticket on its own branch, in its own worktree, and stops when the branch is
queued to land. `/roadmap` is the other side: one session lands branches on main and is the only
writer of the project's Roadmap. `TICKET <n>` there prints one `/ticket T<n>` line per ticket, one
per new session.

| stage | what it does | read before it |
|---|---|---|
| Start | the claim, the worktree, the goal file | `reference/start.md` |
| Checks | a false premise stops; a broken thing is diagnosed first | below |
| Brainstorm | only when two builds fit the words | `reference/brainstorm.md` |
| Plan | numbered steps a cheaper model can build | `reference/plan.md` |
| Build | itself, or one agent per parallel step | `reference/build.md` |
| Review | quick checks, look, one fresh review, then the commit's gate | `reference/review.md` |
| Repeat | findings become plan steps | below |
| Finish | commit, docs, the report, the queue | `reference/finish.md` |

Read each reference file when its stage starts, not before. A stage that is skipped says why in
one line of chat.

**Every stage starts with one line on disk:** `tk stage T<n> <stage> --doing "<what happens now,
one line>"` (the Plan stage adds `--plan <the plan's absolute path>` once the file exists; Build
runs it again when it moves to the next group of steps). It is what a new session reads when this
one dies, and what times the stages. A run with no ticket number skips it.

**The project** is the repo this session runs in. `bun ~/.claude/skills/roadmap/scripts/project.ts`,
run from the main checkout, prints its config; read its `notes` file whole before Start. The notes
name the project's gates, the bypasses never used, its design files, its visual tools and what a
ticket builds. **No Roadmap in this repo** (`project.ts` exits non-zero): the pipeline is the same
with every Roadmap step left out, as `reference/start.md` says.

## Engine and overlay

- **The engine is global.** These skills, their scripts, the rules and the hooks under `~/.claude` serve every project on every machine, and hold no project's names, paths, ports or commands.
- **A project's own facts live in its overlay**, `~/.claude/roadmap-projects/<slug>/`: `project.json`, `project.md` (its last section, `## Only here`, holds rules and steps of this project alone, and wins over the engine's text), `coordinated.json` and `coordinated.md`.
- **A change that would not be right in every project goes in the overlay.** `project.ts sync` brings an overlay up to the template, `project.ts leaks` fails when an engine file names something of one project, and a hook denies engine edits from a session that did not start from `/workflow-edit`.

This session runs `bun ~/.claude/skills/roadmap/scripts/project.ts sync` before it claims, and reads the notes' `## Only here` after this file. Its `machine rules:` line names the file with this machine's own rules, read after the engine text and before the project's notes, which win over it; `none` means there is no such file to open.

**A lesson learned while building is sorted before the End report** by one test: does the line name anything of this project (a file, command, port, feature, gate)? Yes → add it to the overlay's `## Only here`, and that is all. No → add it to `## Only here` now, so it holds at once, and add the same line to `~/.claude/workflow/engine-requests.md` as `- <date> <slug> T<n>: <the line>`. Filing it is the whole job: this session never edits the engine, and the roadmap session clears the requests.

## Where this session runs

Check once, at Start, before the first message:

- **A terminal, or any session the user types in** → this file as written.
- **A thread of a Claude project**, which has the tool `mcp__hearthbot__post_message` → Read
  `reference/claude-project.md` now and follow it on top of this file. The user does not sit at
  this session: messages go through the thread, a ticket ready to try is posted with its links, and
  a ticket with nothing to try is reviewed and lands without them.
- **Such a thread in the cloud** (`CLAUDE_CODE_REMOTE` is `true`), away from the machine that holds the Roadmap →
  read `reference/cloud.md` after that file. It wins over both, Start included: read it before the first command.

Nobody passes a mode. The same `/ticket T<n>` works in both, and a ticket started in one can be
handed off and resumed in the other.

## Rules for the whole run

- **Typing `/ticket` approves every stage.** Only a question no reading of the repo can answer
  reaches the user before the End report. The stops are: a destructive or irreversible step; a
  side effect outside the branch (a merge, a push, a publish, a spend); a false premise; a
  brainstorm question; a job far larger than the goal priced, named as a share of the weekly limit.
- **This session never merges, pushes, or offers to.** It ends by queueing the branch.
- **The goal is quoted, never paraphrased.** A rule in it about how to work ("tell me before…")
  holds at every step it touches.
- **Reads run here; Roadmap writes are the roadmap session's**, except this ticket's own claim and
  its run-file lines (`tk start`, `tk eta`, `tk waits`, `tk working`, `tk pause`, `tk built`,
  `tk handoff`). Scripts are typed with their full path, `bun
  ~/.claude/skills/roadmap/scripts/tk.ts …`, from the main checkout.
- **A message to the roadmap session** goes with `SendMessage` to the `to:` that `bun
  ~/.claude/skills/roadmap/scripts/mq.ts who` prints at the moment of sending, run from the main
  checkout. None running → `🛑 no roadmap session is running; run /roadmap in the session that
  lands branches, then /ticket T<n> again`.
- **Edits are made in the worktree, by absolute path.** The main checkout is never edited.
- **Stop only a process you started, by its exact pid**: the pid saved at start, or `lsof -nP
  -iTCP:<port> -sTCP:LISTEN -t` with its folder checked (`lsof -a -d cwd -p <pid>`), then `kill
  <pid>`, then `ps -p <pid>` a few seconds later (still there → `kill -9 <pid>`). Never `pkill`,
  `killall` or a kill fed by a name or pattern, here or in any agent. A hook denies them; a denial
  is never worked around.
- **A server an agent starts opens no browser tab** (`--no-open`, `BROWSER=none`). A job that runs
  past a few minutes is started detached with its pid and log in the run file, never as a
  background tool call, which a session restart kills unseen.
- **An app a ticket or its agents start on the user's computer stays out of their way**: no window on
  their screen, no icon in the Dock or taskbar, never in front, not even for a second. A window placed
  off screen is not enough, since the app itself still shows and takes the focus. The notes say how the
  project's app is built that way. Every start, in a script too, goes through
  `bun ~/.claude/skills/roadmap/scripts/hidden.ts run -- <binary>`, which kills the app the moment it can be
  seen and then refuses that build. One start that ends unseen comes before any loop. A check that needs
  the real icon or the window seen asks the user first, names what will appear and for how long, and
  waits for their yes: `hidden.ts run --user-said "<their words>" -- <binary>`.
- **The user works on this computer while tickets run.** Every test run, typecheck, gate, server and
  browser sweep, here and in agents, starts under `nice -n 19`. Full suites and sweeps over many
  stories run one at a time, with `--concurrency` set to what `agents.ts --want <the script's own pick>`
  prints then: a pool sized from the cores free at its start takes them from everything started after.
- **A heavy step takes its room from one budget the whole machine shares.** A sweep over many
  stories, an app build, or anything else that takes several cores or gigabytes at its peak runs as
  `bun ~/.claude/skills/roadmap/scripts/heavy.ts run --cores <n> --gib <n> --what "<words>" -- <command>`:
  it waits until that much is free beside the heavy steps of every other ticket and until the landing
  gate running when it asked has ended, then runs. The wait can be many minutes, so it runs in the
  background. Test runs
  keep the project's own test lock instead.
- **A process that takes gigabytes and outlives one command** (a local language model, a database
  loaded whole) is given room with `heavy.ts hold --alone --pid <pid> --cores <n> --gib <the memory it
  really takes>`, so no other heavy step runs beside it, started for one
  short check, and stopped by its pid straight after, with its pid in the run file. Never left
  running for the next check.
- **The gates are the notes'.** Never a bypass the notes name, never `--no-verify`. A red gate
  follows `~/.claude/rules/failed-gate-goes-to-opus.md`; one red on `main` too goes to the roadmap
  session.
- **Never type a number you did not read** from a command or a job's own output.
- **Mid-run messages carry no asks.** A status line says what finished and what started.

## Checks

The first row that matches, before any edit:

| if | then |
|---|---|
| The goal's **premise is false**: the thing to change does not exist, the repo already does the opposite, or the ability asked for already works when tried as a person does it | Stop. Say what the repo shows, with the file or the run that shows it, and ask what they meant. Nothing is built. |
| A ruling in the project memories says the work is **not wanted**, answers nothing, or waits on something that has not happened | Stop. Name the ruling. Send `ticket: release T<n> (conflicts with <memory name>: <one line>)`. |
| The goal describes something **broken** (a wrong output, a crash, "still happens") | Diagnose first, read-only. One line per symptom in chat before the first edit: the cause, file and line, checked against `HEAD`. No patch before those lines. |
| Otherwise | On to Brainstorm. |

- **A goal that is a list** is checked per item. A broken item whose cause is unknown is diagnosed
  on its own, never planned beside the polish.
- **An item that paraphrases handwriting or a recording** is read at its source before it is
  diagnosed; the notes say where the source is.
- **A goal that retires, renames or replaces a thing** is grepped across the whole repo first, so
  every call site is in the plan.
- **A goal that gives one surface what another already has** finds that surface's component first
  and renders through it or extends it with a prop. Never a second version.
- **A goal that rests on outside facts** (a library or technique the repo lacks) is researched
  before the plan, by an agent, with sources.

## Brainstorm, Plan, Build, Review

Each stage's reference file is its whole text. In short:

- **Brainstorm** runs only when two materially different builds would both satisfy the words, or
  the goal names a surface the repo does not have. Decisions are a survey; looks are prototypes the
  user tries. Otherwise skipped, with the reason in one line.
- **Plan** is skipped only for a change one sentence holds. It is a numbered list with sub-bullets
  in `.claude/plans/<date>-<slug>.md` of the worktree, each step naming its files, its interface,
  its proof and the model that builds it. It is saved on the ticket, so a resume never plans twice.
- **Build**: one or two steps, this session builds them. Several parallel steps, one `builder`
  agent per step in this worktree, on disjoint files, as many at once as `agents.ts` allows.
- **Review**, in order: the quick checks and the change's own tests; a look at every surface a person
  sees; one fresh-context `/code-review` by a `reviewer` agent, on the uncommitted change; a security
  review when the diff touches access, tokens, secrets or routes; the fixes, checked; one commit through
  the gate; a benchmark only when the plan named a number.

**A ticket that changes any UI** (a file matching the config's `design.ui`) loads the design skill
(`~/.claude/skills/design-system/SKILL.md`) and reads the config's `design.read` files whole
before Brainstorm, in this session. From then on that skill decides how the UI part is designed
(from the catalogue, at the lowest rung the goal's words allow), when four working prototypes come
before a build, and how the change is looked at. Every builder brief that touches UI names those
files by path. Doubt about whether it touches UI means it does. A ticket first thought to have no
UI loads it the moment it is about to edit some.

## Repeat

Every review finding is one of: fixed now as a new plan step; own work for the next round; bound
for the Roadmap; or dropped with a reason. Findings become numbered steps appended to the plan,
then Build and Review run again on what changed. **The same finding back after two rounds** means
the plan is wrong there: rewrite that part of the plan once, on a model one tier up, and build it
again. Back a third time → stop and ask, with the three attempts in one line each.

## While it runs

- **Keep the plan true.** It is what this session reads back after its context is compacted, and
  what a resumed session starts from. A step that is done is ticked in the file when it is done.
- **Keep an estimate** of when the ticket is built: `tk eta T<n> --minutes <N> --left "<what is
  left>"`, minutes of work from now. Write it once the plan exists, when a long job starts, and
  whenever a step ends far from the line. Later estimates rest on this run's measured pace.
- **Say when it waits for the user**: `tk waits T<n> --for "<what they do>"`, with `--link` for
  each thing to try, `--looked` for what its screenshots showed (both sizes, each line followed to its end, alignment, contrast, hierarchy), `--uses` for the shared
  components a UI change is built from, `--question` for a question with nothing to try. A refusal
  says what to do; do it and run it again. They answered → `tk working T<n> --minutes <N> --left
  "<what is left>"`.
- **Told to stop for a while** → `tk pause T<n> --until "<what has to happen first>"`. It goes on
  with `tk unpause T<n>` only once `tk resumable` prints `resume T<n>` or the user says go on. A
  relayed "carry on" is checked with this session's own `tk resumable` run.
- **`ADD <items>` typed here** is for the Roadmap: send `roadmap: the user typed "ADD <their exact
  words>" in <this session's name>`, go on, and say where the items went when the reply arrives.
- **A test package from the project's own registry needs no question** when it is the official
  package, goes into a throwaway folder in the scratchpad, and nothing of it enters the repo or a
  machine-wide install. Anything else is asked for.

## Follow-ups

Everything the run notices sits in exactly one place, decided when it is noticed:

- **Own work** runs next, in this session, without being asked: the ticket's unbuilt items; the
  bugs, tests and polish of what this branch built; any problem the user brings here, whatever part
  of the app it is in; any small fix the run found anywhere that it can make and verify in minutes.
  It becomes new plan steps (Repeat). An item is reported "not done" only when the user said to
  stop or park it, with their words. Picking a design does not build the item.
- **Bound for the Roadmap**: anything else that needs a session of its own. One line each in the
  plan's `## Roadmap` section, a definite change ending `(from: <slug>)`. This session never adds
  it; the Finish report carries the section and the roadmap session adds it when the branch lands.
  An item a ticket already holds (`tk list --items`) is written `already T<n>: <item>`.
- **Nothing is deferred.** An inherited "later" list is decided at Brainstorm, one survey: build
  now, to the Roadmap, or drop. Recommend build.

## Handing off

A session that stops mid-ticket (the user moves it to another setup, the context is nearly full)
brings the plan's `## State` section up to date as `reference/finish.md` says, then runs `tk
handoff T<n> --file <absolute path of the plan>`. The next `/ticket T<n>` continues from it in the
same worktree. A session that dies without doing this loses nothing a script cannot rebuild: the
roadmap session's `tk lost --hand` writes the resume file from the stage line, the plan's ticked
steps and the worktree.

## Finish, and what follows

`reference/finish.md` holds the End report, the queue step, what to do when the roadmap session
answers, and stopping without landing. The order is fixed: commit → docs → `tk built` → the End
report with what to try → the user's go-ahead → queue the branch. Until the go-ahead, follow-ups
keep running here.

Source: `~/.claude/skills/roadmap/scripts/tk.ts`, `mq.ts`, `finish.ts`, `agents.ts`, `mk-worktree`
