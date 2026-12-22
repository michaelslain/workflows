# Never Create GitHub Repos Without Approval

_Never create a GitHub repository (gh, API, connector or UI) unless the user explicitly asks in that message; local `git init` is fine_

A task that would end in "create a repo and push" stops at the local commit and says so; do not offer the remote as a next step. Do not `git init` a plain folder unprompted either.

**Why:** a remote repo is outward-facing under their identity and deleting it does not unpublish it. Related: [[never-push-without-explicit-consent]], [[first-commit-sunrise]].

Examples and history: `~/.claude/rule-notes/never-create-github-repos-without-approval.md`
