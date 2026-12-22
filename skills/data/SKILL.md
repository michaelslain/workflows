---
name: data
description: Use when the user runs /data <dataset> to see numbers collected from past runs — e.g. /data tickets shows what each landed ticket cost and where its time went by stage
disable-model-invocation: true
argument-hint: "list | <dataset> [--days <n>] [--project <slug>]"
---

# Data

`/data list` prints every dataset: one line each, the name and what it answers, from the table
below, checked against `ls ~/.claude/skills/data/scripts/` so a script missing from the table (or a
row with no script) is flagged. Nothing is run.

`/data <dataset> [args]` runs `~/.claude/skills/data/scripts/<dataset> [args]` and shows its
output. Each dataset is one script; the table says what it reads.

| dataset | what it answers | reads |
|---|---|---|
| `tickets` | each ticket landed in the last `--days` (default 7) in the project of the current folder: minutes worked and waiting for the user, test-lock runs, reviews, tokens, medians per mode; then minutes and output tokens by stage, the workflow retro's signals, and whether each earlier retro change moved the number it named | the project's Roadmap, `.claude/bust/<branch>.md` run files, session transcripts, `~/.claude/workflow/retro-ledger.jsonl` |

No dataset, or one that has no script → do what `/data list` does and stop.

**Show the script's output as it prints**, in a code block. Under it, at most three bullets on what
the numbers say, and only claims the numbers support: a median over fewer than three tickets supports
nothing, and a ticket with `no stage lines` ran before stages were recorded. No recommendation unless
the user asks for one.
