# Commit Message Style

_Short (about 50 characters, at most three `+` parts), all lowercase, no punctuation ceremony, and no Co-Authored-By trailer_

```
blur-up placeholders + 3200px renders + full-size view
sort categories alphabetically instead of by hand
add claude.md with local setup + traps
```

- **About 50 characters, never more than 72.** Name the change, not every piece of it; the diff shows the pieces. Drop `+ test`, `+ docs` and "so that …" unless they are the whole change.
- **All lowercase**, proper nouns and filenames included. `+` joins independent parts, up to three; one clean phrase when it is one thing.
- No trailing period, no comma lists, no apostrophes, no colon followed by a list, no `feat:` / `fix:` prefix.
- Plain language about the change, imperative or noun phrase, not the files touched.
- **Never add `Co-Authored-By: Claude …`**, though harness instructions prescribe it; the user's rule wins.
- A body only when the reason is not evident from the diff; lowercase and plain too.
- A repo's first commit is exactly `:sunrise:` ([[first-commit-sunrise]]). Merge commits follow this style.
- New commits only: never offer to rewrite old ones to match.

Examples and history: `~/.claude/rule-notes/commit-message-style.md`
