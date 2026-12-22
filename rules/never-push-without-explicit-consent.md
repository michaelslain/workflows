# Never Push Without Explicit Consent

_Never run git push (including deleting remote branches) unless the user explicitly asks in that message_

Finish merges, verification and cleanup on your own, then report how far ahead `main` is and stop. Local `main` ahead of origin is a correct end state; do not offer to push. A green gate authorizes a merge, not publication.

**Two standing exceptions, plain `git push origin main` only:**
- A landing started while this session's own requested push is still in flight cancels that push and re-pushes after the verified merge.
- A session the user started `/roadmap` in (or `/coordinated-roadmap`) pushes `main` each time its merge queue empties.

No hook gates this: once the user has asked for a push, run it without a second confirmation; without that, nothing will stop you, so do not.

Examples and history: `~/.claude/rule-notes/never-push-without-explicit-consent.md`
