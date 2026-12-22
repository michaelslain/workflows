---
name: transcript
description: Use when the user asks for the path to the current chat's transcript file (the raw JSONL session log), e.g. "/transcript" or "what's the transcript path"
---

# Transcript Path

Print the absolute path to the current session's transcript JSONL file — never open or read it, just report the path.

## How

The transcript lives at `~/.claude/projects/<encoded-cwd>/<session-id>.jsonl`, where `<encoded-cwd>` is the current working directory with every character that is not a letter or digit (`/`, `.`, spaces, …) replaced by `-`, and `<session-id>` is `$CLAUDE_CODE_SESSION_ID`.

Run:

```bash
encoded=$(pwd -P | sed 's/[^a-zA-Z0-9]/-/g')
transcript="$HOME/.claude/projects/${encoded}/${CLAUDE_CODE_SESSION_ID}.jsonl"
ls -la "$transcript"
```

Report the `transcript` value back to the user as the transcript location. If `ls` fails (file not found), fall back to `ls -t ~/.claude/projects/${encoded}/*.jsonl | head -1` and note it's the most-recently-modified transcript in that project directory rather than a confirmed exact match.

Never name the variable `path`: in zsh, `path` is the array tied to `PATH`, so assigning it wipes
`PATH` and the next command fails with `command not found: ls`.
