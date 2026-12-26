---
name: cloud-init
description: Use when the user types /cloud-init, or asks to run a project's tickets in the cloud, keep them going with the computer closed, or switch a project between cloud and local. It checks what the project needs, shows every change first, and turns it on or off.
argument-hint: "[on | off]"
---

# cloud-init: build a project's tickets in the cloud

With it on, the coordinator of the project starts each ticket in a cloud thread. A running ticket goes on with the
user's computer closed. The Roadmap, the merge queue, the landing and the dashboard stay on the
computer, so nothing lands and no new ticket starts until it is open. A project is on or off by itself, and can be
switched while tickets run: each finishes where it started.

It does not raise how many tickets a week holds. They spend the same Claude usage.

## Set it up

Run from the repo's main checkout. `bun ~/.claude/skills/cloud-init/scripts/init.ts` changes nothing; it prints
where the project stands and ends in `next:`, the one step to do. Do it, run it again, until it says `nothing`.

1. **Not set up for a Roadmap** (it says so and exits) → `/roadmap-init` first.
2. **Each `need:`** is met as its `//` says. Every `note:` and `change:` line goes to the user, in plain words, before
   anything is written. A repo link is asked for, never guessed. Creating a repo and pushing
   each need their yes, by name.
3. **The environment** (below), once for every project: the same one serves them all.
4. **Turn it on:** `init.ts --on`, on the user's yes to the `change:` line. Commit the overlay to `~/.claude`
   (`~/.claude/rules/commit-user-scope-config.md`). A roadmap thread that is running is told to read
   `~/.claude/skills/coordinated-roadmap/SKILL.md`, "Tickets in the cloud".

`/cloud-init off` is `init.ts --off`, at once.

## The environment

A cloud thread starts blank. The project's cloud environment runs a setup script before Claude starts, and
`~/.claude/skills/cloud-init/setup.sh` is the one that installs these skills, rules and guards from their public repo.

1. No session on the computer can create an environment or choose a project's. Ask the user for both, with the script
   ready to copy in a code block:
   - at https://claude.ai/code, the environment menu, **Add cloud environment**: name `workflow`, the script under
     **Setup script**, the network access their other environments have;
   - in the project, **Project settings > Environment**: click the name `workflow`, so its tick moves.
2. Have the coordinator start one new cloud thread with this prompt: `A read-only check of what this session started
   with. Before any command, say from your own context whether the skill workflow-edit, the user rule "Commit Message
   Style" and the agent types builder and reviewer (or workflow:builder and workflow:reviewer) are there. Then print
   ~/.claude/workflow-install.log, and say which hooks ~/.claude/settings.json lists under PreToolUse. Then call the
   Agent tool once with no model and the prompt "reply ok", and report its exact result. Change nothing.`
3. It passes when the skill and the rule are there, `guardrails.py` and `agent-budget.py` are listed, and the call without a
   model is denied. Missing agent types are no failure: a ticket goes on without them
   (`~/.claude/skills/ticket/reference/cloud.md`). Then `init.ts --checked workflow`.
4. It fails → the log's words go to the user, and nothing is turned on. A cloud ticket never runs without the guards.

The environment keeps its installed copy for about two days, so its rules and guards can be that old. A ticket reads its
skills and scripts from a new clone instead, so a pushed change to those reaches the next ticket.

Source: `~/.claude/skills/cloud-init/scripts/init.ts`, `~/.claude/skills/roadmap/scripts/cloud.ts`
