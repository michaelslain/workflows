# Workflow

How work gets built with Claude Code on this setup: one session owns a project's Roadmap and lands
branches on `main`, and one session per ticket builds a branch from a goal to ready-to-land. This
file says what each part is, the three ways the system runs, where a change to it goes, what is
shared between machines and what is not, and how to check an install.

```text
user:      /roadmap
user:      ADD the export button does nothing
roadmap:   Added as T12, third in the queue.
user:      TICKET 2
roadmap:   /ticket T10
           /ticket T12
user:      (pastes each line into a new session; each builds, reviews and queues its branch)
roadmap:   T10 landed on main.
```

## Engine and overlay

- **The engine is global.** These skills, their scripts, the rules and the hooks under `~/.claude` serve every project on every machine, and hold no project's names, paths, ports or commands.
- **A project's own facts live in its overlay**, `~/.claude/roadmap-projects/<slug>/`: `project.json`, `project.md` (its last section, `## Only here`, holds rules and steps of this project alone, and wins over the engine's text), `coordinated.json` and `coordinated.md`. An overlay may also hold `product.md` and `security.md` (private pages every ticket reads), `verify/` (how to check things by using them, read only by tickets) and `routines/` (checks that repeat every few days).
- **A change that would not be right in every project goes in the overlay.** `project.ts sync` brings an overlay up to the template, `project.ts leaks` fails when an engine file names something of one project, and a hook denies engine edits from a session that did not start from `/workflow-edit`.

**Three layers, read in this order; the later one wins:**

| layer | where | holds |
|---|---|---|
| engine | `skills/`, `rules/`, `hooks/`, `agents/`, `workflow/writing-standard.md`, this file | what is right for every project on every machine |
| machine | `~/.claude/machine.md`, written on that machine and never synced | what differs on this machine: an employer's review or push policy, tools that are missing, models that are allowed, where repos live |
| project | `~/.claude/roadmap-projects/<slug>/` | one repo's gates, paths, ports, design files and its `## Only here` rules |

A ticket id is the project's `prefix` (one to three capitals in its `project.json`) and a number: `T12`
in one project, `W3` in another, so an id names its project when several run at once. This text writes
`T<n>` for an id of any prefix.

A machine with nothing of its own has no `machine.md`. A session reads the engine text of its skill,
then `machine.md` when it exists, then the project's notes.

### Writing a `machine.md`

It is a plain note in sentences, with no fixed keys: each line says what this machine does differently
and the sessions follow it. Keep it to what differs; anything right everywhere belongs in the engine.
A work laptop's file might read:

```markdown
# This machine

- Repos live under `~/work/`. Never read or write a repo outside it.
- Never push to `main` and never merge a branch into it: a ticket's Finish ends with an open pull
  request, and a person merges it after review.
- Every ticket's diff gets one human review before Finish; say in the thread that it is waiting.
- Do not set `workflowretro.enabled` in a repo: the workflow improver stays off here.
- Models: Sonnet for builders, Opus for the session. Fable is not available here.
- `gh` is not installed; use `git` and say when a step needs the web page.
```

A rule here wins over the engine's text and loses to nothing but the user. The roadmap, ticket and
coordinated skills read the file at their start, so a change reaches sessions started after it; tell
a running session directly.

### Machine edits

`machine.md` changes what a session is told. When a machine needs a shared file itself to differ (a
script's behaviour, a hook, a step of a skill), it makes a machine edit, which an update puts back:

```bash
bun ~/.claude/skills/roadmap/scripts/project.ts edit-engine          # allow the edit in this session
# ... change the shared files ...
bun ~/.claude/skills/roadmap/scripts/edits.ts record <name> --why "<what this machine changes, and why>"
bun ~/.claude/skills/roadmap/scripts/edits.ts list
```

Each edit is two files in `~/.claude/machine-edits/`, which is never shared: `<name>.md`, the change
in words, and `<name>.patch`, the same change as a diff. The words are the edit. After an update the
install script replays every patch; one that no longer fits prints `redo <name>`, and a session reads
the words, makes the change again in the new file and records it. A shared file changed without a
record is copied to `machine-edits/unrecorded/` before the update overwrites it. A machine with
machine edits installs from the workflows repo and never publishes to it. An edit every machine would
want is not a machine edit: it is asked for upstream as an option of the shared system.

## The skills

| skill | what it is |
|---|---|
| `/roadmap` | makes the session the roadmap session: the only writer of the project's Roadmap and the only place branches land on `main`. `ADD <words>` saves a goal as a ticket; `TICKET <n>` prints `/ticket T<n>` lines to start |
| `/ticket T<n>` or `/ticket <idea>` | builds one ticket in its own worktree through fixed stages: start, checks, brainstorm, plan, build, review, repeat, finish. It writes the briefs for its `builder` and `reviewer` agents itself and ends by queueing its branch |
| `/coordinated-roadmap` | the same Roadmap run from a Claude project with no lines to paste: a roadmap thread works out how many tickets fit, and the project's coordinator starts one thread per ticket and relays between the user and the threads |
| `/roadmap-init` | the way in for any repo: finds whether it needs a set up, an update or nothing, and does it |
| `/roadmap-ticket-init` | the set up itself: its overlay from `skills/roadmap/template/`, its Roadmap, and the files a Claude project needs |
| `/cloud-init` | sets a project up to build its tickets in cloud threads, which go on with the computer closed, and switches it on and off |
| `/workflow-edit` | the way to change any of this: decides engine or overlay, names the file, lists the checks |
| `/design-system` | how a UI change is designed and checked; a ticket loads it when its change is one a person sees |
| `/clean` | a whole-repo sweep (duplication, dead code, conventions, bugs, docs against code) that ends in a findings brief `/ticket` builds |
| `/clarify` | explains how one thing works, lists its gaps and suggested changes, then waits |
| `/data <dataset>` | numbers from past work; `tickets` shows what each landed ticket cost and where its time went |
| `/recommend` | the model and effort for a task, from `rules/model-allocation-policy.md` |
| `/update-workflows` | copies this setup into the shared repo and pushes it |

Two agent types exist, `builder` and `reviewer` (`agents/`). Both start with no rules and no memory;
everything one needs is in the brief the ticket writes for it. A new kind of work is a new brief,
not a new agent type.

The rest of `skills/` are tools for one kind of task and take no part in the Roadmap.

## Three ways it runs

In each of them a project's gate runs in one of two places, switched with `project.ts mode cloud` and
`project.ts mode local`: on the machine that lands, or in the repo's CI, which a landing asks by
pushing the merge to `gate/<branch>` and reading the check. The second needs a CI workflow for that
prefix in the repo and its job name as `cloud.check` in `project.json`.

Where tickets are built is a second, separate switch, for a Claude project: `project.ts tickets cloud` and
`project.ts tickets local`, set up with `/cloud-init`. In the cloud each ticket is a cloud thread with a clone of its
own; it pushes its branch, and the roadmap thread on the machine claims, queues and lands it with `cloud.ts`.

The Roadmap, the merge queue and every script are the same in all three, so a project moves between
them at any time. One roadmap session runs per project at once.

| | terminal | Claude app, Code tab | Claude app, a project |
|---|---|---|---|
| started with | `/roadmap` in the main checkout | `/roadmap` in a session on the repo | `/coordinated-roadmap` in the project |
| a ticket starts when | the user pastes a `/ticket T<n>` line into a new terminal session | the user pastes it into a new session | the coordinator starts a thread for it |
| how many run at once | the user's choice | the user's choice | computed from the machine's free memory and cores, the week's usage, the tickets ready and the project's cap; in the cloud, every ready ticket |
| the user tries a change | at the address the ticket's End report gives | the same | at the link the coordinator posts; a ticket with nothing to try lands after a clean review |
| what is running | `dash.ts` and `tree.ts` in a terminal | the Roadmap panel | the project's page and the panel |

A session that dies loses nothing that is on disk: each stage writes one line to the ticket's file
before it starts. The roadmap session finds tickets whose session is gone at its start, writes a
resume file for each and prints the `/ticket T<n>` line that picks it up.

## Where a change goes

Every change to the system starts with `/workflow-edit`, which holds the full table. In short:

| the change | goes in |
|---|---|
| right for every project on every machine | the engine, edited from a session that ran `/workflow-edit` |
| right for this machine only | `~/.claude/machine.md` |
| right for one project only | that project's overlay: a config value, a section of its notes, or a line under `## Only here` |
| a fix a ticket finds that every project should have | the ticket writes it to its overlay, where it holds at once, and adds one line to `~/.claude/workflow/engine-requests.md`; the project's workflow engineer, or the roadmap session where there is none, moves it into the engine |
| a pattern across many tickets | the workflow improver: an hourly check by a script, no model, starts the workflow retro when enough tickets landed and something went wrong in them; each change it makes names the number it expects to move, and one that moves nothing is reverted |

## Shared and per machine

| | where | shared through the workflows repo |
|---|---|---|
| skills, rules, agent types | `skills/`, `rules/`, `agents/` | yes |
| the stories behind the rules | `rule-notes/` | no; a rule's "Examples and history" line points at a file only this machine has |
| this file, the writing standard, the engine's path list, the optimizations list | `WORKFLOW.md`, `workflow/` | yes |
| hook scripts | `hooks/` | yes; each machine wires them into its own `settings.json` |
| which hooks run, permissions, the default model, plugins | `settings.json` | no; `plugins.md` lists the enabled plugins |
| project overlays | `roadmap-projects/` | no: they hold one machine's paths and ports |
| this machine's own layer | `machine.md`, `machine-edits/` | no |
| what runs produce: tickets, run files, the merge queue, retro reports | each repo's `.claude/`, `~/.claude/workflow-retro/` | no |

## Check an install

A machine installs and updates from its checkout of the workflows repo: `git pull && bash install.sh`.
The script copies the shared folders into `~/.claude`, leaves skills and hook scripts of that machine
alone, wires the two guard hooks into `settings.json`, and replays the machine edits. After it:

```bash
bun --version && git --version                                          # both print a version
bun ~/.claude/skills/roadmap/scripts/project.ts list                    # this machine's projects, or nothing yet
cd <a repo> && bun ~/.claude/skills/roadmap/scripts/project.ts next     # what this machine and this repo need, or ready:
cd <a repo> && env -u TK_PROJECT bun test ~/.claude/skills/roadmap/scripts ~/.claude/skills/coordinated-roadmap/scripts   # 0 fail
bun ~/.claude/skills/roadmap/scripts/project.ts leaks                   # leaks: none
```

The tests build a project from the blank template in a scratch folder, so they pass on a machine
with no project of its own. The two hooks the engine relies on are wired in each machine's `settings.json` as
`PreToolUse` commands (`"command": "$HOME/.claude/hooks/<name>"`; the first on every tool, the second on
`Bash|Agent|Skill|Edit|Write|NotebookEdit`): `hooks/guardrails.py` (refuses engine edits outside `/workflow-edit`, an agent
call with no model, a second review in one ticket, a tool that opens a browser tab, a kill by name)
and `hooks/agent-budget.py` (the tool-call budget a brief gives its agent). Without them the skills
still run and nothing is refused. Two more are set per machine and per repo: `project.ts sync`
writes `~/.claude/.git/hooks/pre-commit` when it is missing, which runs the leak check on every
commit to `~/.claude`; and a repo whose `core.hooksPath` is `~/.claude/hooks/git` runs its own hooks
through `hooks/git/_dispatch`, which notes pushed commits for the workflow retro when the repo also sets
`git config workflowretro.enabled true`. That setting is also what turns the hourly improver on; a machine
that does not want it leaves it unset, and nothing else depends on it.

Source: `~/.claude/workflow/engine.json`, `~/.claude/skills/roadmap/scripts/project.ts`, `~/.claude/skills/workflow-edit/SKILL.md`
