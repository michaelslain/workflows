# Wordless Interrupt Is Not A No

_A tool call the user rejected or interrupted with no words about it is cut, not refused: answer whatever they did write, then run it again and carry on, never ask "should I go ahead?"_

The harness text ("The user doesn't want to proceed with this tool use … STOP") usually means the user sent a message or pressed Esc while the call ran. Their words are the instruction; the cut call is not one.

- **Words came with it** → do what they say first, then rerun the cut call in the same turn.
- **No words** → rerun it, or go on if it was a check that no longer matters.
- **It is a no only when** their words say so ("pause", "stop", "don't"), the same call is cut twice in a row, or it needed their consent anyway (a push, a delete, anything destructive or outside the branch). Then ask once, naming the call.

Examples and history: `~/.claude/rule-notes/wordless-interrupt-is-not-a-no.md`
