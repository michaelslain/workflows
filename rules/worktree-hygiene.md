# Worktree Hygiene

_Delete a worktree and its branch the moment its work lands, and check for abandoned ones at the start of any session that touches a repo_

**On merge, as its last step:** `~/.claude/skills/roadmap/scripts/rm-worktree <name> <integration-ref>`, or by hand:

```
git worktree unlock <path>          # mk-worktree locks every worktree it makes
git worktree remove <path>          # refuses if dirty: trust that
git branch -d <branch>              # -d, never -D
git worktree prune
```

**At the start of repo work:** `git worktree list`. Leftovers → say so and offer to remove them, with facts. Deleting any other worktree is always confirmed by the user.

**Abandoned means all of these, shown with real output:**
- `git -C <path> status --porcelain` is empty;
- `git -C <path> rev-list --count <default>..HEAD` is 0 (non-zero: the directory can go, the branch stays; say which);
- the branch is checked out nowhere else;
- it is not `.claude/worktrees/landing`, the folder landings are merged and tested in, which is kept;
- it is not locked. A locked worktree is live, however clean. Unlocked is not proof of abandonment either. A lock older than a day whose run is plainly over is listed as "stale lock?"; the user decides, you never unlock it yourself.

`node_modules` is never a reason to keep a directory.

**Traps:** `prunable`, or a failing `status` ("not a git repository"), is UNKNOWN, never clean: the home directory was renamed once, so run `git worktree repair <path>` first. `git stash push -- <file>` reverts to HEAD, not to the file's earlier state; copy files to back them up.

Examples and history: `~/.claude/rule-notes/worktree-hygiene.md`
