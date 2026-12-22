# Memories Dont Reach Subagents

_`builder` and `reviewer` start with no rules or memories, and no subagent knows what this session learned; inline any rule a subagent must follow into its dispatch prompt_

- **`builder` and `reviewer`** (`omitClaudeMd: true`) get only the dispatch prompt and the repo's `CLAUDE.md`.
- **Every other type** loads the rules, CLAUDE.md and the memory index, a large start it re-reads on each call. Never pick one just to get the rules loaded.
- **No type** gets this conversation: what the user said, what you found, a ruling made an hour ago.

**Before dispatching**, quote in the prompt every rule the task could violate. With a plan, the shared ones go once in its `## Rules for builders`, and each prompt says to read that first; the prompt holds only what is specific to the task.

**What a builder needs:** framework conventions that fail silently (Solid: never destructure props), commit style with its negatives (no prefix, no Co-Authored-By), formatting, scope (report findings, do not fix them inline), what counts as a pass (`SKIP` and `UNSAFE` are not), tool traps such as a default port, `--no-open` on any server, searches rooted at the repo, `:sunrise:` for a repo's first commit, plans and scratch in `.claude/`, and conventions learned this session.

**A preference stated mid-run** goes three places: `SendMessage` to every RUNNING agent, the plan's `## Rules for builders`, and a rule file if it should last.

Controller-only rules (model choice, agent types, reply format) stay out of dispatches.

Examples and history: `~/.claude/rule-notes/memories-dont-reach-subagents.md`
