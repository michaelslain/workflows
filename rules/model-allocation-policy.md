# Model Allocation Policy

_Which model tier and effort level to use for which kind of work, across all projects_

| Tier | Use for |
|---|---|
| **Haiku** (5.5; no effort setting) | mechanical work: locating, scanning, surveys, research legwork, browser driving, extraction, edits whose brief holds the exact change |
| **Sonnet 5.6** | bounded implementation, review of one group of steps, fixers, docs, surveys that must judge |
| **Opus 5.6** | planning, design, root-causing, hard implementation, final whole-branch review, risky areas (concurrency, security, migrations, public interfaces). In a ticket's Build never a first builder or review fixer, however risky the findings, except styling inside a third-party editor theme |
| **Fable 5.2** | scarce, never a default: ambiguous root-causing after Opus at xhigh bounced, architecture, long-horizon ambiguous work |

List price in/out per Mtok: Fable $10/$50, Opus $4/$20, Sonnet $2/$10, Haiku $1/$5.

| Effort | Use for |
|---|---|
| **xhigh / max** | heisenbugs, bounced root-causing, sessions over ~30 minutes of thinking; not for long written deliverables on Fable |
| **high** | design, hard implementation, multi-subsystem plans, reviewers and judges |
| **medium** | the default: ordinary planning (Opus), bounded implementation and fixers (Sonnet) |
| **low** | Sonnet on edits whose brief holds the exact change |

- **Every `Agent` call and Workflow `agent()` names its `model`, and `effort` unless it is Haiku.** Never inherit by accident, above all from Fable. The `agent-model` hook denies an Agent call without one (except `fork`).
- Survey/locate → haiku; survey that judges, implement, fix → sonnet medium (high if tricky); review of one group of steps → sonnet high; final or risky review → opus high; planning → opus medium, high for several subsystems; bounced bug → opus high → xhigh → fable high.
- **Two custom worker types, `builder` and `reviewer`.** Both start blank, so the brief carries the role, the rules and the files ([[memories-dont-reach-subagents]]); the model and effort are chosen per dispatch from the table. No other custom type is added: a new kind of work is a new brief.
- **Placing a few new items on a Roadmap** → sonnet high; re-sorting the whole queue → opus high.
- **No Opus on breadth work:** parallel research and survey agents are Haiku or Sonnet.
- **Escalate:** had all the context and got it wrong → a tier up. Skipped files, tests or checks → more effort or a tighter prompt.
- **Reviewers** get fresh context and execution evidence (test output, numbers), not just the diff. Never Haiku for a verdict.
- **Delegate fan-out; keep one dependent chain on one model** at lower effort.
- Tell builders and fixers to verify before reporting and to keep working without checking in; tell an agent at xhigh/max not to launch its own reviewers.
- Do not change effort mid-conversation; set it at dispatch.

**Main session:** Opus 5.6 at medium for nearly everything, `/ticket` included; high for hard bugs, design, architecture, code review of a whole codebase and conflicted merges; Sonnet 5.6 for quick questions and docs. Asked which to use for a given command → the per-command table in the notes file.

Examples and history: `~/.claude/rule-notes/model-allocation-policy.md`
