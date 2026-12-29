# Build — itself, or one agent per parallel step

## Who builds

| the plan has | built by |
|---|---|
| one or two steps, or steps that each need the last | this session |
| several steps in a parallel group | one `builder` agent per step, all in this worktree |
| many uniform steps (the same edit across many files) | one Workflow script (this line is the instruction to use it), its agents capped at what `agents.ts` prints |

There are no worktrees per step and no merge between steps: parallel steps touch disjoint files in
one worktree, and this session commits.

**How many at once:** `bun ~/.claude/skills/roadmap/scripts/agents.ts --want <steps in the group>`
prints `agents: <N>`. Start N, and start the next as each one returns. Ask again before each batch:
other tickets share the machine. A hook holds every session to that number, in any stage: an agent
started past it is refused until one of the session's own returns.

## The brief

`builder` and `reviewer` are blank agents: they start with no rules, no memories and none of this
conversation, only the repo's `CLAUDE.md`. This session writes each brief, and the brief is all the
agent knows. Every `Agent` call names its `model`, and `effort` unless it is Haiku.

```
Worktree: <absolute path>. Work only there, by absolute path.
Read first: <the plan's absolute path>, sections "Rules for builders" and "Files and interfaces"
<and for a UI step: the design files, by path, the component catalogue among them, and the lines of
the design skill's constraints that apply, as text>.

Your step: <the step, copied from the plan with its files, interface and proof>.

You may edit only: <its files>. Anything else you find wrong, report; do not fix it.
Do not commit, merge or push. Do not start a server on a port outside <the ports you give it>;
any server opens no browser tab (--no-open, BROWSER=none). Never start the app itself or anything that opens a window. Stop only processes you started, by pid.
A test that starts a server, an agent or any other process stops it in its cleanup, by pid with its
children, so it is gone when the test fails or times out too.
Search only inside the worktree. Start every test, typecheck, server and probe with `nice -n 19`,
one at a time, on the files your step reaches.

Budget: <N> tool calls

Done means: <the proof command> prints <what>. Run it and read its output before you report.
Keep working until it passes; do not stop to check in.

Report: what you changed (files), the proof's last lines, anything found and not acted on.
```

The `Budget:` line is enforced by a hook, which stops the agent a few calls past it: 60 for an
ordinary step, 80 for one that also writes a story or a test file. An agent stopped by it does not commit and reports
what is left, and the rest becomes a new step.

Add what this run learned that the step could break (a trap, a ruling the user gave). A rule the
user states mid-run goes to every running agent with `SendMessage`, and into the plan's Rules for
builders.

## While building, whoever builds

- **A broken thing waits for its cause lines in chat; a visible change waits for the
  what-a-person-sees list.** Thinking and tool output are not chat.
- **Follow the area's conventions**, and build from the components the app has. Anything new is for
  a need no shared component covers.
- **A story is written to be tried**: the real control that triggers the change, every control in
  it doing what it does in the app, its data live state a click changes.
- **Iterate on the one focused test**, its globs quoted. The full gate runs once, on the commit.
- **Anything noticed that is not this goal** is written into the plan (State or Roadmap), not
  fixed. A cause of the goal's own symptom is the goal, wherever it sits.
- **When a builder returns**, read its proof lines, not its summary. Tick the step in the plan. A
  failed proof goes back to the same agent once with the output; a second failure goes one model
  tier up with both attempts.
- **Tick steps and rewrite `## State` as you go**, and `tk eta` when a group ends far from the
  estimate.

## The commit

One commit on the branch once the review's fixes are checked (`reference/review.md`, step 4); later
rounds add one commit each. The message follows the user's commit style: about 50 characters, lowercase,
at most three `+` parts, no prefix, no trailer of any kind.

- Send the gate's output to a log (`mkdir -p .claude/run && git commit … > .claude/run/gate.log
  2>&1`) with the call's longest timeout and nothing that kills it early: a killed commit commits
  nothing and can leave the index locked. Read failures from the log and rerun only that file.
- Red → `~/.claude/rules/failed-gate-goes-to-opus.md`, whose step 1 says how a commit goes on after a
  flake without a second full run. The fixer for what stays red is a `builder` on Opus at
  high effort with the log path.
- `git log main..HEAD` lists only this ticket's commits. Others mean the base was collapsed by a
  landing: `git rebase --onto main <base>`, rerun the focused checks, write the new `base:`.
