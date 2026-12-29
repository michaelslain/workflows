---
name: workflow-edit
description: Use before changing the workflow system under ~/.claude in any way - a skill, a rule, a hook, an agent type, a roadmap or ticket script, how tickets are sorted, started, reviewed or landed, how a Claude project runs a Roadmap automatically, or one project's own config and notes - to put the change in the right place, check it in every way the system runs, and get it to the sessions already running
---

# workflow-edit: change the workflow in the right place

## Engine and overlay

- **The engine is global.** These skills, their scripts, the rules and the hooks under `~/.claude` serve every project on every machine, and hold no project's names, paths, ports or commands.
- **A project's own facts live in its overlay**, `~/.claude/roadmap-projects/<slug>/`: `project.json`, `project.md` (its last section, `## Only here`, holds rules and steps of this project alone, and wins over the engine's text), `coordinated.json` and `coordinated.md`.
- **A change that would not be right in every project goes in the overlay.** `project.ts sync` brings an overlay up to the template, `project.ts leaks` fails when an engine file names something of one project, and a hook denies engine edits from a session that did not start from this skill.

## First: engine or overlay

Ask one question: would this change be right in every project, on every machine?

- **Yes → the engine.** Run `bun ~/.claude/skills/roadmap/scripts/project.ts edit-engine` before the
  first edit; without it the hook refuses the edit.
- **Right for every project, but on this machine only → a machine edit.** The same mark, the edit, then
  `bun ~/.claude/skills/roadmap/scripts/edits.ts record <name> --why "<what this machine changes, and why>"`,
  which keeps it in `~/.claude/machine-edits/` so an update puts it back (`WORKFLOW.md`, "Machine
  edits"). After an update prints `redo <name>`: read `machine-edits/<name>.md`, make that change
  again in the files it names, and record it under the same name. Text a session should merely be
  told goes in `machine.md` instead.
- **No → that project's overlay**: a value in `project.json` or `coordinated.json`, a section of
  `project.md` or `coordinated.md`, or a line under `## Only here`. No mark is needed.

A bug one project showed is still the engine's when the cause is a script or a step of the flow.
Engine text that names one project's value is a defect: move the value to the section of that
project's notes that owns it and have the engine name the section.

**Start by reading what is waiting**: `~/.claude/workflow/engine-requests.md` (one line per fix a
ticket found that every project should have) and each overlay's `## Only here`. A line there that is
still true with every project noun removed is written into the engine and deleted from the overlay
and the requests file. A line that is not is left, and its request is closed with the reason.

## Where a change goes

| the change is about | edit |
|---|---|
| the roadmap session: the queue, landing, pushing, the Roadmap's cards, `TICKET` commands | `skills/roadmap/SKILL.md`, `roadmap/reference/{tickets,landing}.md` |
| what every stage of a ticket obeys | `skills/ticket/SKILL.md` |
| one stage of a ticket (start, brainstorm, plan, build, review, finish) | that stage's file in `skills/ticket/reference/` |
| a ticket running as a thread of a Claude project | `skills/ticket/reference/claude-project.md` |
| a ticket built in a cloud thread: what it sends, and what the roadmap thread runs for it | `skills/ticket/reference/cloud.md`, `skills/coordinated-roadmap/SKILL.md` ("Tickets in the cloud"), `skills/roadmap/scripts/cloud.ts` |
| setting a project up for the cloud, and what a cloud session has installed at its start | `skills/cloud-init/` |
| what a builder or reviewer starts with | `agents/{builder,reviewer}.md`; what one is told for a task is the brief the stage file writes |
| a command, flag or output of the scripts | `skills/roadmap/scripts/` (`tk`, `mq`, `land`, `lock`, `state`, `dash`, `tree`, `watch`, `audit`, `numbers`, `retro`, `improver`, `hidden`, `strays`, `temps`, `project`, `agents`, `heavy`, `machine`, `edits`, `cigate`, `cloud`, `issues`, `strays`) |
| the roadmap thread of a Claude project: when it fills places, what it posts | `skills/coordinated-roadmap/SKILL.md` |
| what the coordinator starts, relays or posts | `skills/coordinated-roadmap/reference/coordinator.md` |
| how many tickets run at once | `skills/coordinated-roadmap/scripts/capacity.ts`; a number there comes from measured data, and one that does not says so beside it |
| a project's own dashboard panels, look and font | the overlay's `coordinated.json` and the panel pages beside it; that project's roadmap thread makes the change and updates the page |
| the project's dashboard (one artifact: the shell with its bar of views, the roadmap panel, the agent tree, the scheduled jobs) | `skills/coordinated-roadmap/page/{dashboard,index,agents,scheduled}.html`, `scripts/panels.ts`, `scripts/jobs.ts` and `scripts/snapshot.ts`; a project's own panels are in its overlay's `panels`; each project's page is a copy, republished to every `dashboardPage` or `agentsPage` in the overlays' `coordinated.json` |
| the panel in the Claude app | the mod in `skills/roadmap-dashboard/` |
| how a UI change is designed and checked | `skills/design-system/` |
| the whole-repo sweep, docs included | `skills/clean/SKILL.md`; how docs are written: `workflow/writing-standard.md` |
| when the hourly workflow improver looks, when it runs the retro and what that may change | `skills/roadmap/scripts/{improver,retro}.ts`, `hooks/workflow-retro-on-push.sh`, `hooks/workflow-retro-prompt.md` |
| what a session is refused (engine edits, an agent with no model, a second review, a visible test app, the agent budget) | `hooks/guardrails.py`, `hooks/agent-budget.py` |
| how every session behaves, in any repo | a file in `rules/`: what to do, the exceptions, one line of why; its stories go in `rule-notes/` |
| what a repo or machine that is new or behind is told to do | `project.ts next`, `skills/roadmap-init/SKILL.md`, `rules/know-the-workflow.md` |
| what a cloud session or a project's coordinator reads of the workflow | `workflow/cloud-skill/`: one skill that reads the public workflows repo, a pointer skill per command, and copies of `agents/{builder,reviewer}.md`. After a new command or a change to those two, update it, raise its version and save it to the claude.ai account with the SavePlugin tool. A change to any other skill or rule reaches the cloud with the push of the workflows repo |
| which paths are the engine | `workflow/engine.json` |
| how a machine installs, updates and keeps its own edits | `workflow/install.sh`, `skills/roadmap/scripts/edits.ts` |
| where a landing's gate runs, and reading it from CI | `mode` and `cloud` in the overlay's `project.json`, `skills/roadmap/scripts/cigate.ts`, `roadmap/reference/landing.md` |
| the letters a project's ticket ids start with | `prefix` in the overlay's `project.json` |
| a path, the Roadmap's location, push on or off, what a UI ticket must pass | the overlay's `project.json` |
| a repo's gates, bypasses, test lock, ranking rule, design files, docs gate | the overlay's `project.md`, in the section that owns it |
| a repo's links to try, what has nothing to try, its cap | the overlay's `coordinated.{json,md}` |
| how a kind of thing is checked by using it | `skills/ticket/verify/<name>.md` for every project, the overlay's `verify/` for one; `verify.ts` picks them |
| a check that repeats every few days | the overlay's `routines/<name>.md`; `routines.ts` says which is due and runs it |
| what a big idea needs before it becomes tickets | `skills/roadmap/reference/ideas.md`, `idea.ts` |
| who a project is for, what it protects and from whom | the overlay's `product.md` and `security.md` |
| a new kind of fact every project must supply | the section or key in `skills/roadmap/template/`, the tables in `skills/roadmap-ticket-init/SKILL.md`, a default in `project.ts`, then the engine text that reads it; `project.ts sync` adds it to each overlay as `none` or the default |
| what this system is, for a person or another machine | `WORKFLOW.md` |

One fact has one home. A stage file holds the stage; `ticket/SKILL.md` holds only what every stage
obeys; anything the roadmap session does belongs in `/roadmap`.

## Changing things under running sessions

Sessions call the scripts on every step and read skill text once, at their start. Before editing,
see what runs: `ListAgents`, and in each project's main checkout
`bun ~/.claude/skills/roadmap/scripts/tree.ts --all`.

- **A script edit is live the moment it is saved.** Edit a copy beside the original, typecheck and
  test the copy, then move it into place.
- **A running watcher is the exception**: `watch.ts` loads `audit.ts`, `slow.ts`, `state.ts` and
  `capacity.ts` with what they import once, at its start, and keeps that copy until it exits. After
  an edit to one of them, the message to each roadmap session says to stop its watcher and start
  it again.
- **Scripts are added to, never renamed, while any session runs**: every command, flag and output
  line a skill parses stays (`ticket T<n> → <branch>`, `/ticket T<n>`, `start <n> now`, `resort:`,
  the `mq done` `ticket:` line).
- **Skill text reaches a running session only by message.** After the change, `SendMessage` each
  running roadmap and ticket session the change in two lines, one message each.
- **The coordinator of a Claude project** keeps its block in the project's instructions and cannot
  read these files. After a change to `coordinator.md`, the roadmap thread sends it the whole filled
  block.
- **A renamed or deleted skill** is named in the message, with what replaces it.

## Verify

Every engine change runs all of these, whichever part changed; an overlay change runs the first block
for its project. Each line prints what its comment says.

```bash
# every way the system runs: the scripts, typed and tested, a project made from the blank template included
cd <a folder with typescript and bun's types installed> && bunx tsc --ignoreConfig --noEmit --skipLibCheck --allowImportingTsExtensions --target esnext --module esnext --moduleResolution bundler --types bun $(ls ~/.claude/skills/{roadmap,coordinated-roadmap,cloud-init}/scripts/*.ts | grep -v '\.test\.ts$')   # no lines
cd <repo> && env -u TK_PROJECT bun test ~/.claude/skills/roadmap/scripts ~/.claude/skills/coordinated-roadmap/scripts   # 0 fail
bun ~/.claude/skills/roadmap/scripts/project.ts leaks                    # leaks: none
bun ~/.claude/skills/roadmap/scripts/project.ts sync --all               # each project matches the template, or what was added
for s in $(bun ~/.claude/skills/roadmap/scripts/project.ts list | cut -f1); do bun ~/.claude/skills/roadmap/scripts/project.ts check $s; done   # ok: per project
```

```bash
# /roadmap and /ticket in a terminal or the Code tab, from each project's main checkout
bun ~/.claude/skills/roadmap/scripts/tk.ts check                         # no lines, exit 0
bun ~/.claude/skills/roadmap/scripts/mq.ts status                        # the queue, no error
bun ~/.claude/skills/roadmap/scripts/dash.ts --once --project <slug>     # one frame
bun ~/.claude/skills/roadmap/scripts/tree.ts --project <slug>            # tickets with their agents, or none
```

```bash
# /coordinated-roadmap in a Claude project
bun ~/.claude/skills/coordinated-roadmap/scripts/capacity.ts --project <slug>   # start <n> now, with the limits; hands nothing out
bun ~/.claude/skills/coordinated-roadmap/scripts/snapshot.ts --project <slug>   # the page's data as json
claude plugin test ~/.claude/skills/roadmap-dashboard                           # 0 fail
```

A `tk` write is tried on a scratch vault, never the real Roadmap:
`TK_PROJECT=<slug> TK_VAULT=<scratch dir> TK_REPO=<scratch git repo> bun tk.ts init`, then the write.
A change to the design skill also runs `cd ~/.claude/skills/design-system/scripts && node --test`.
What these cannot show (a thread a coordinator starts, a ticket landing through the queue) is said in
the report as not run.

## Finish

- Read `~/.claude/workflow/writing-standard.md` before writing skill text; every line added follows
  it: present tense, no dates, ticket numbers or quotes in a skill or rule.
- One commit to `~/.claude` for the batch, per `~/.claude/rules/commit-user-scope-config.md`,
  naming the place: `roadmap engine <change>`, `ticket <change>`, `<slug> overlay <change>`. Its
  pre-commit hook runs the leak check. Never push.
- Report which place changed and why it belongs there, one line each.

Source: `~/.claude/skills/roadmap/scripts/project.ts`, `~/.claude/hooks/guardrails.py`, `~/.claude/workflow/engine.json`
