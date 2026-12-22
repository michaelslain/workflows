# Never Search The Whole Disk

_Every `find`, `fd`, `bfs` or `grep -r` is rooted at the repo, a worktree or a scratch dir, never `/` or `~`_

- Repo: `git grep`, `git ls-files`. Worktree or scratch: `find <dir>`. An installed package: `<repo>/node_modules/<pkg>`.
- **`| head` does not bound it:** with no match the walk runs to the end of the disk.
- A file in a removed worktree is gone, and one not under the repo is a finding to report; do not look everywhere.
- Put this in dispatch prompts.

**Why:** a disk walk costs its agent nothing visible and slows every other session's tests until they time out.

Examples and history: `~/.claude/rule-notes/never-search-the-whole-disk.md`
