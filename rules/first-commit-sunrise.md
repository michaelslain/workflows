# First Commit Sunrise

_The first commit in any repo must have the message ":sunrise:"_

In every repository, the **first commit** must use exactly the message `:sunrise:` (the literal emoji shortcode, not the rendered 🌅).

**Why:** A convention the user asked for explicitly. They did not state a rationale — treat it as a fixed personal convention, not something to reason about or adapt.

**How to apply:**
- Applies only to the initial commit of a repo. Every later commit uses a normal descriptive message.
- Check with `git log --oneline` first: if the repo has no commits yet, the next one is the `:sunrise:` commit.
- The commit still carries whatever files are being added — the message is what's fixed, not the content.
- Still follow the usual rule of committing only when asked; this governs the message when a first commit does happen.
- Co-authored-by trailers apply as normal.
