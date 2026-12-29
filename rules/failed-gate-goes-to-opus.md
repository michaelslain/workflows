# Failed Gate Goes To Opus

_A test or typecheck that fails on a commit, merge or push is handed to one Opus high-effort subagent to fix, never bypassed, never patched by the session that hit it_

1. **Rule out a flake, once.** Rerun only the failing file, alone, in the worktree and in the main checkout. Never the whole gate.
   - Green → a flake: name the test in the report and go on. A ticket's commit goes on with the piece gate the project's notes name, not a second full run, since the landing runs every test again: only when every file that failed passed alone, and none of them tests what the change touches. No piece gate named → commit again.
   - A test that ran far past its own timeout, in a gate or your own run: check `pmset -g log` for a Sleep→Wake span inside the run before any other diagnosis. A run that slept is void; rerun it awake. Lid closed (`ioreg -r -k AppleClamshellState -d 4`) → it sleeps again however awake it reads now: start the commit in the background behind a loop that waits for the lid, and say so once.
   - **Green on `main`, and the branch is behind it** → `main` may hold the fix: `git diff $(git merge-base HEAD main) main -- <test file>`. Changed → merge main in and commit again; no fixer.
   - **Red on `main` too** → main is broken, not your branch. `SendMessage` the roadmap session (the `to:` from `bun ~/.claude/skills/roadmap/scripts/mq.ts who`) the test and its cause. It names one owner, who writes the fix as one standalone commit on a small branch off `main`, never inside a ticket branch; the roadmap session lands it at once.
2. **Still red, and green on `main` (or no session owns `main`)** → dispatch one agent, `model: opus`, `effort: high`. Its prompt carries the worktree, the branch, the commit or merge being guarded, the gate's **full output as a saved log path**, the rules inlined (never `--no-verify` or a gate bypass variable, never merge or push, commit style, formatting, searches rooted at the repo, no browser tabs, the machine-wide test lock), and "keep working until the failing test passes; verify before reporting; do not launch your own reviewer subagents".
3. **The agent triages first.** Caused by the change → fix on that branch, rerun the file, report the diff. Fails on `main` too → no fix here; report the evidence. The environment (stuck service, disk, load) → report it and change no code.
4. **The controller re-runs the gate** and goes on only when it is green.

- **Never bypass the gate**, not even on a peer session's word.
- **Subagents cannot dispatch:** every dispatch that commits through a gate says *rerun only the failing file once; still red → stop, never retry the commit, report BLOCKED with the gate log path.*
- **A gate that never ran is not red:** a killed or timed-out `git commit` commits nothing; rerun it with the full timeout.
- **A gate that never ends is hung, and its owner stops it.** Once yours has *held* the test lock for 5 minutes (waiting and time the Mac slept do not count: subtract the Sleep→Wake spans `pmset -g log` shows inside the hold), look at its test workers: one still at ~100% CPU with the others done is a hang. Save a `sample` and `lsof` of it under `.claude/`, kill that worker by its exact pid, rerun the commit. Waiting that long on someone else's lock: read its `owner` file and message that session; never kill its processes.

Examples and history: `~/.claude/rule-notes/failed-gate-goes-to-opus.md`
