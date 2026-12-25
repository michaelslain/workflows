# Know The Workflow

_Asked about the workflow, the Roadmap, tickets or a repo's set up, in any repo: check with one command and recommend what it says, never answer from memory or ask another project_

`bun ~/.claude/skills/roadmap/scripts/project.ts next <repo path>` changes nothing and prints what the repo needs: `/roadmap-init`, an update with its command, or nothing.

- **Say its `do:` line as your recommendation**, and run it when the user asked for the set up or the update.
- **Recommend it unasked, once,** when the user plans several pieces of work in a repo that is not set up. A quick question or a one-off fix is not this.
- **How it all works:** `~/.claude/WORKFLOW.md`.
- **In a thread of a Claude project**, send the coordinator the answer in full: it cannot read this machine.

**Why:** the workflow is the same in every repo, so a new project never has to work it out alone.
