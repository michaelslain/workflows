---
name: cloud-init
description: Use when the user types /cloud-init, or asks to run a project's tickets in the cloud, keep them going with the computer closed, or switch a project between cloud and local. It checks what the project needs, asks only for what the user alone can do, and turns it on or off.
argument-hint: "[on | off]"
---

# cloud-init: build a project's tickets in the cloud

With it on, the coordinator of the project starts each ticket in a cloud thread. A running ticket goes on with the
user's computer closed. The Roadmap, the merge queue, the landing and the dashboard stay on the
computer, so nothing lands and no new ticket starts until it is open. A project is on or off by itself, and can be
switched while tickets run: each finishes where it started.

Every ticket in Ready starts at once, since none of them loads the computer. They spend the same Claude usage as before, so
more at once uses up the week sooner; `maxTickets` in the project's `coordinated.json` caps the number when that is unwanted.

## Set it up

The user typed `/cloud-init`, so the switch itself is asked for: go through to the end and report, and stop only where a
step below needs them. Run from the repo's main checkout. `bun ~/.claude/skills/cloud-init/scripts/init.ts` changes nothing;
it prints where the project stands and ends in `next:`, the one step to do. Do it, run it again, until it says `nothing`.

In a thread of a Claude project, what "the coordinator" does below is asked of it in a message. In a session outside a Claude project,
say that cloud tickets are started by a project's coordinator, and have the user type `/cloud-init` in the project's chat.

1. **Not set up for a Roadmap** (it says so and exits) → `/roadmap-init` first, then on with this.
2. **Each `need:`** is met as its `//` says. A repo link is asked for, never guessed. Creating a repo and pushing
   each need the user's yes, by name.
3. **The environment** (below).
4. **What it needs to run there.** A cloud thread has only what is in the repo. Clone origin's main into a scratch folder,
   with nothing git ignores copied in, and run the notes' quick checks. Red → a line in the project's notes says what the
   check needs and how it is made up there. The app needs a database, storage or a secret to be looked at → the overlay gets a
   file, named in `coordinated.md` by its whole path so the brief carries it, that runs the app on made-up data. It is tried in
   that clone. A real key, password or `.env` file never goes into it, a brief or the environment.
5. **Turn it on:** `init.ts --on`. Commit the overlay to `~/.claude` (`~/.claude/rules/commit-user-scope-config.md`). A
   roadmap thread that is running is told to read `~/.claude/skills/coordinated-roadmap/SKILL.md`, "Tickets in the cloud".
6. **Report**, short: that it is on, each `note:` and `change:` line in plain words, what waits while the computer is
   closed, and that `/cloud-init off` goes back.

`/cloud-init off` is `init.ts --off`, at once.

## The environment

A cloud thread starts blank unless the project's cloud environment installs the workflow before Claude starts.
`~/.claude/skills/cloud-init/setup.sh` is the script that does, from the public repo of these skills. One environment serves
every project; which one a project uses is a setting of that project, and no session can read it. So check first:

1. The coordinator starts one new cloud thread with this prompt, and nothing is asked of the user yet: `A read-only
   check of what this session started with. Before any command, say from your own context whether the skill workflow-edit
   (without a prefix) and the user rule "Commit Message Style" are there. Then print ~/.claude/workflow-install.log, and say which
   hooks ~/.claude/settings.json lists under PreToolUse. Then call the Agent tool once with no model and the prompt
   "reply ok", and report its exact result. Change nothing, and send the user nothing.`
2. **It passes** when the skill and the rule are there, `guardrails.py` and `agent-budget.py` are listed, and the call
   without a model is denied. Then `init.ts --checked <the environment's name>`, and the check thread is resolved.
3. **Nothing is there** → the project uses another environment. Ask the user, in one message, then check again:
   - the environment exists (`init.ts` names it) → in this project, **Project settings > Environment**, click the name
     so its tick moves;
   - it does not → first, at https://claude.ai/code, the environment menu, **Add cloud environment**: name `workflow`, `setup.sh`
     whole under **Setup script** (paste it in a code block to copy), and the network access their others have.
4. **The log says `FAILED`** → its words go to the user, and nothing is turned on. A cloud ticket never runs without the
   guards.

The environment keeps its installed copy for about two days, so its rules and guards can be that old. A ticket reads its
skills and scripts from a new clone instead, so a pushed change to those reaches the next ticket.

Source: `~/.claude/skills/cloud-init/scripts/init.ts`, `~/.claude/skills/roadmap/scripts/cloud.ts`
