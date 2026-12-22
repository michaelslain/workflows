# Skip Skill Baseline Tests

_When the user asks for a skill to fix a problem they have, write it; no baseline subagent run first_

Their request already names the failure. Read the skills and rules the new one overrides, then write it. Use subagents only when the user asks for a test or an eval. Covers new skills and edits alike; then commit per [[commit-user-scope-config]].

Examples and history: `~/.claude/rule-notes/skip-skill-baseline-tests.md`
