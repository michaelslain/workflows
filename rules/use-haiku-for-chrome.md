# Use Haiku For Chrome

_Haiku only clicks through pages in Chrome; it never judges what it sees_

- **Clicking through a live page in Chrome** (`mcp__claude-in-chrome__*`: navigate, click, type, run a script you wrote, save a screenshot) goes to a Haiku subagent with an exact script: the `select:` ToolSearch line, the snippet, what to return (numbers, file paths). Never from the main loop.
- **Haiku returns raw output, never a verdict.** "Looks OK" from it is not a check.
- **Looking at a UI change is not this.** Stories are shot by a script and the frames are read by the session that made the change (`~/.claude/skills/design-system/reference/look.md`); a whole-app pass is read by Sonnet in batches.
- A workflow subagent cannot dispatch, so Chrome driving there is its own `model: 'haiku'` stage.
