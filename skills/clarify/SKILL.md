---
name: clarify
description: Use when the user types /clarify, or asks how something works, what is missing in it and what you would change before any change is made - "how does X work", "list how it works and the gaps", "walk me through X then tell me what you'd fix"
argument-hint: "<the thing: a feature, a skill, a script, a flow>"
---

# Clarify

Explain one thing as it is, say where it falls short, propose changes, and stop. Nothing is edited.

1. **Read it.** The code, skill or config itself, every file it calls, and what records how it has
   gone (tests, logs, a run's numbers). Claims come from what you read, not from its name or docs.
   A part you did not read is listed as not read.
2. **Answer in three sections, in this order.**
   - **How it works**: numbered, in the order things happen, one line a step, each naming its file.
     Plain words; a term the user has not used is explained in a few words.
   - **Gaps**: numbered. What fails, is missing, is done twice, or depends on someone remembering.
     Each with the evidence (a file and line, a run, a number) and what it costs. A guess is marked
     as one.
   - **Suggested changes**: numbered, each naming the gaps it closes, the size of the change (a line,
     a file, a new script) and what it would break or need. Your recommended set is marked.
3. **Wait.** End with one question: which changes to make. Make none until the user answers, however
   small. Their answer may add, drop or rewrite items; what they choose is then built as usual
   (`/ticket` in a repo with a Roadmap).

Keep it short enough to read in one sitting: a thing with more than about ten steps is explained at
the level of its parts, and the user picks a part to open.
