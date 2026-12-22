# Docs Follow Writing Standard

_Any edit to docs (a docs/ page, a README, CLAUDE.md, an agent guide, a skill's reference page) follows `~/.claude/workflow/writing-standard.md`; read it before writing_

- It applies to a one-line fix too: present tense, no history ("no longer", "was removed", issue numbers, hashes), no hand-written counts, and the line sits in the section that owns the fact. You need not rewrite the rest of the page.
- **Not covered:** code comments, commit messages, chat replies, agent scratch in `.claude/`.
- A dispatch that writes docs carries this instruction in its prompt or the plan's `## Rules for builders`.
- Run the repo's docs gate when it has one before calling the edit done.

Examples and history: `~/.claude/rule-notes/docs-follow-writing-standard.md`
