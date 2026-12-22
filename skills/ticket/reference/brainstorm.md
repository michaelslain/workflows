# Brainstorm — only when the words leave a real choice

Runs on Opus at high effort (this session when it is Opus; otherwise one agent that returns the
options). Skipped for every other goal, with the reason in one line of chat: ambiguity the repo
resolves is not ambiguity.

## When it runs

- **Two materially different builds would both satisfy the words.** How a person performs an action
  (a button, a menu, a key, a popup at the caret) is such a choice. So is a new look asked for
  without its shape.
- **The goal names a surface the repo does not have**: a new subsystem, with nothing to read.
- **The goal is to decide something with the user** (names, a taxonomy, a structure). The repo
  shows what things are called now, not what they should be.
- **The goal file carries an inherited "later" list.** Those items are decided here, every time.

## How

- **Ask only what changes the build.** Facts are read from the repo or the tool's docs, never
  asked; preferences are asked.
- **A decision is a survey**: `AskUserQuestion`, the recommendation first, every option standing on
  its own in product words (a setting, a view, a source), never in the user's own file or note
  names and never in a flag or library name without the few words that say what it does.
- **A choice between looks, or between ways to do an action, is prototypes**, never options in
  words: one story in the worktree with every option side by side and working, drawn with the
  app's own components, opened the way it opens in the app. Four options by default. Every option
  is measured like the real build, the ones you do not recommend too. The link goes to the user in
  prose; no survey before or after it.
- **A pick is the next round's base, not the go-ahead.** "The third is best" or "a mix of two and
  three" starts another round of four from there. Real code waits for the user's own build word,
  which is never asked for.
- **Every option keeps every constraint the goal already states.** An option that breaks one is not
  an option.
- **Inherited "later" items**: one survey, multi-select where it fits, each item in product words:
  build now, to the Roadmap, or drop. Recommend build unless building breaks a working feature or
  another ticket owns the files. An item the goal file marks in scope is already decided.

## What it leaves

No spec file. The design is stated in chat in a few sentences and written into the plan's header
under `## Design`, with each answer the user gave quoted. Then Plan, without waiting.
