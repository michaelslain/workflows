# Landing a branch on main

`bun ~/.claude/skills/roadmap/scripts/land.ts <branch>` does all of this in one command for a
project whose config has `mergeGate`. Read this file when it ends on a `stop:` line, when the
project has no `mergeGate`, or when the order of several branches has to be chosen.

Rules that hold throughout:

- **Landing never pushes**, and never deletes a remote branch. The loop's own push step is the
  only push.
- **Each branch lands as exactly one ordinary commit on main.** It is merged first and collapsed
  after: never `git merge --squash` straight onto main, never a rebase.
- **`main` never points at the unverified merge.** The merge is made on a detached HEAD; main moves
  once, to the collapsed commit, after the gate passed.
- **Nothing is removed until the merge is verified.**

## The order of several branches

Work it out from evidence; the order they were queued in carries no meaning beyond priority
entries. Per branch: `git log --oneline main..<b>`, `git diff --name-only main...<b>`, `git
merge-tree --write-tree --name-only main <b>`; per pair: `git merge-tree --write-tree --name-only
<a> <b>` (a dry run that touches nothing).

1. Disjoint file sets go in any order: smallest first.
2. Two that touch the same files, or whose pair dry run conflicts: the smaller one first.
3. A branch that renames or deletes files another edits goes last.
4. A refactor, or a dependency or build-file change others build on, goes first.
5. Ties: smallest first.

Say the order in one line and start. Each branch is landed whole (merged, verified, collapsed,
cleaned up) before the next, so each is verified against a main that holds the ones before it.

## Where the gate runs

`bun ~/.claude/skills/roadmap/scripts/project.ts mode` prints it; `mode cloud` and `mode local`
switch it, at any time. A landing already running finishes where it started.

- **local**: `land.ts` runs the project's `mergeGate` command on this machine.
- **cloud**: `land.ts` pushes the merge to `gate/<branch>` on `origin`, the repo's CI runs the gate
  on it, and `land.ts` reads the check `cloud.check` names. Nothing is tested on this machine and no
  session watches the run. A job cancelled before it started is run again; `gate: none` means no
  check appeared or the wait ran out, and is rerun with `land.ts <branch> --resume`. A red check's
  failed lines are in the gate log, and the "Gate red" path takes it as it takes a local red.

Everything else about a landing is the same in both: the merge, the collapse to one commit, the
cleanup, `mq done`.

## By hand, when the project has no `mergeGate`

1. `mq start <branch>`. The main checkout is clean (`git status`); stash anything in it and say so.
2. `git switch --detach main`. No `git pull`.
3. `git merge --no-ff <branch>`. Conflicts → the next section.
4. `M=$(git rev-parse HEAD)`, then `mq note <branch> --m <M> --log <gate log>`.
5. **Verify `M`**, all of:
   - `git status` clean, `git diff --check` empty, no conflict markers in the changed files;
   - `git merge-base --is-ancestor <branch> $M` exits 0;
   - the project's typecheck and fast tests on the merged tip (the notes' Gates name the command),
     in the background, logged to `.claude/coord/gate-<branch>-<HHMMSS>.log`. When the merge
     changed a package manifest or lockfile, install first. A staged-files gate checks nothing
     here.
   - The verdict is the log's last line against the pass line the notes name, never the exit code
     and never a grep over the whole log.
   - A test that passes on rerun alone is a flake: name it. Timeouts only, in a part of the repo
     the merge does not reach, are load: name them with the diff that rules the merge out.
6. **Collapse**, only after step 5 passed:
   ```
   NEW=$(git commit-tree "$M^{tree}" -p "$M^1" -F <message file>)
   git update-ref -m "land: collapse $M" refs/heads/main "$NEW" "$M^1"
   git switch main
   ```
   The message: a one-line subject for the branch as a whole in the user's commit style, then
   `squashed from <branch> (N commits)`, a blank line, and `git log --reverse --no-merges
   --format='- %s' $M^1..$M^2`. No trailer. Then check: `HEAD^{tree}` equals `$M^{tree}`; HEAD has
   one parent, `$M^1`; `git status --porcelain` is empty. Any of them false → `git update-ref
   refs/heads/main "$M^1"`, report `$M`, stop.
7. **Clean up** (below), then `mq done <branch> --sha <new main sha>`.

## Conflicts (`stop: conflict`)

The merge is open on a detached HEAD.

- For each conflicted file, read both sides and reconcile their intent. Never a blind `--ours` or
  `--theirs`. Remove every marker, `git add`, then `git diff --check` and `git status`.
- Finish with plumbing, never `git commit` (which would run the commit gate on a tip the landing
  gate tests anyway): `M=$(git commit-tree "$(git write-tree)" -p HEAD -p <branch> -m "merge
  <branch>")`, then `git reset -q --hard "$M"`.
- **A resolution that changes or combines both sides' logic gets a second opinion** before the
  collapse: one `reviewer` agent (`model: opus`, `effort: high`), given `git show --remerge-diff
  $M`, `git diff $M^1 $M^2 --stat` and both sides' intent. A finding is fixed and the gate rerun.
  A mechanical resolution (import lines unioned, a lockfile regenerated) skips it; say which it
  was.
- Then `land.ts <branch> --resume`.
- **A conflict that cannot be resolved with confidence** goes back to the sender: `git merge
  --abort`, `git switch main`, `mq fail <branch> --reason "conflicts: <files>"`, and the message
  `merge queue: <branch> conflicts: <files>`.

## Red gate (`stop: red`)

Rerun only the failing file, alone, once. Green → `land.ts <branch> --resume --gate-ok "<file>
passed alone"`. Still red → the sender fixes it (the loop's "Gate red"): its worktree and branch
stay, this checkout goes back to `main`, `mq fail`, the message with the log path.

## Clean up

`land.ts` does this; by hand, in this order, as the last step of each landing:

1. **Stop every process the report's `Cleanup:` block names**, by pid. A port with no pid: `lsof
   -ti :<port>`, and only after `lsof -a -d cwd -p <pid>` shows it belongs to this worktree.
2. **Sweep for what the block missed**, by path: `lsof -t +D <worktree path> 2>/dev/null | sort
   -u`. Stop only a runtime, bundler or browser process. A `claude` process, a shell or an editor
   whose folder is the worktree is someone's live session, never a leftover.
3. Remove each scratch path the block names, exactly those.
4. `~/.claude/skills/roadmap/scripts/rm-worktree <name> "$M"`, with the pre-collapse merge sha: it
   unlocks, checks the branch tip is in `$M`, removes the directory and deletes the branch. A
   refusal because the tip is not in `$M` means the sender committed again: `mq requeue <branch>
   --front`.
5. `git worktree prune`. A `status` that fails with "not a git repository" is unknown, never
   clean: `git worktree repair <path>` first.

A process that does not reference this worktree's path is never stopped. Other worktrees are never
removed here: they are listed, with facts, and the user decides.
