# Commit User Scope Config

_Any session that edits `~/.claude` skills, rules, hooks, agents, settings.json or statusline.sh commits those edits to the `~/.claude` git repo before it ends, without being asked_

`~/.claude` is a local git repo with an allow-list `.gitignore`. This is standing consent to commit in THIS repo only; project repos still wait for the user to ask.

- **One commit per session's batch**, made by the controller once the edits are done, not per file and not while subagents still edit.
- Message per [[commit-message-style]], naming the skills or rules touched.
- `git -C ~/.claude status --short` first, read anything unexpected, then `git -C ~/.claude add -A && git -C ~/.claude commit -m "..."`.
- **Edits someone else left uncommitted** are committed separately first, with a message saying they predate this session.
- **Never push**; there is no remote, and none is created without the user asking.
- No `.bak` copies: git is the backup. Revert with `git -C ~/.claude checkout <rev> -- <path>`.
- **Subagents do not commit here**; say so in a dispatch that edits `~/.claude`.
- **Rules stay short.** `rules/<name>.md` is loaded into every session, so it holds only what to do, the exceptions and one line of why. Stories, dates, quotes and measurements go in `rule-notes/<name>.md`, which no session loads by itself.

Examples and history: `~/.claude/rule-notes/commit-user-scope-config.md`
