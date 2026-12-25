---
name: roadmap-init
description: Use when the user types /roadmap-init, or asks in any repo or Claude project how the workflow, the Roadmap or tickets work there, whether a repo is set up for them, or to bring a repo or this machine up to the newest workflow. It finds what the repo needs (a set up, an update, or nothing) and does it.
argument-hint: "[repo path]"
---

# roadmap-init: get a repo onto the newest workflow

1. Run `bun ~/.claude/skills/roadmap/scripts/project.ts next <repo path>`. It changes nothing.
2. Follow what it prints:

| line | do |
|---|---|
| `workflow: <n> change(s) behind` | say so and run the `do:` line under it first |
| `repo: … is not set up` | tell the user each `note:` line, then read `~/.claude/skills/roadmap-ticket-init/SKILL.md` and follow it for that repo |
| `bad: …` | repair what the line names, by the step of `roadmap-ticket-init` that writes it |
| `behind: …` | run the `do:` line under it, then fill each section it added as `none` that has an answer in this repo |
| `ready: …` | change nothing; tell the user the two ways to start |

3. Run it again. It ends in `ready:`.

- **Asked only how it works** → stop after step 1: answer from `~/.claude/WORKFLOW.md`, and end with
  what step 1 says this repo needs.
- **In a thread of a Claude project** the coordinator cannot read this machine: send it the answer in
  full. After a set up, also send it the text under "The standing instructions" in
  `~/.claude/skills/coordinated-roadmap/reference/coordinator.md` with the slug filled in, for the
  user to paste into the project's instructions once.

Source: `~/.claude/skills/roadmap/scripts/project.ts` (`next`)
