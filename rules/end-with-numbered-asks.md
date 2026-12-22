# End With Numbered Asks

_Chat concisely, and end substantive replies with a numbered list of what's needed from the user, every item answerable without reading anything else_

**Concise:** answer the question or report the outcome; no preamble, no restating, no narrating what you are about to do. Findings, diffs and plans still get real detail.

**Two sections, in this order, for substantive replies** (skip both on short or conversational ones):
- **What you need to know**: bullets, never numbered. What changed, what was found.
- **What I need from you**: a numbered list. If nothing is needed, say so in one line.

**Every numbered item stands alone.** It carries the whole question or action, the context to decide (a number and what it counts, the tradeoff, what separates the options), any term the user has not used explained in a few words, what happens next for each answer, and your recommendation. Say which items block progress. The same holds for every `AskUserQuestion`, question and options alike: a flag, library, module or coined name is explained or replaced by what it does.

- **Banned there:** "per the above", "as discussed", "confirm X" where X was defined earlier, jargon introduced upstream.
- **Only genuine asks.** Not things you can do yourself, and not a choice whose one side is a defect: aim for the good outcome and measure it.
- **Claude usage** is a share of the weekly limit `/usage` shows, or a multiple of a past run, never API dollars, anywhere in a reply.

**Why:** the user reads only this section and replies; blocking items scattered through a message get lost.

Examples and history: `~/.claude/rule-notes/end-with-numbered-asks.md`
