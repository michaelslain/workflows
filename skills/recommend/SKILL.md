---
name: recommend
description: Use when the user types /recommend — with no argument, print the model + effort ladder from the user's rules; with a task after it, recommend the one model and effort for that task and say why
argument-hint: "[task description]"
disable-model-invocation: true
---

# recommend — which model, which effort

`/recommend` answers from the user's own rules. It never invents tiers or prices.

| form | does |
|---|---|
| `/recommend` | prints the full ladder: what each tier and each effort level is for |
| `/recommend <task>` | one recommendation for that task: model, effort, one-line why |

## Read the sources fresh, every time

The rules change. Do not answer from memory of an earlier read — `Read` these before replying:

1. `~/.claude/rules/model-allocation-policy.md` — **the source of truth.** Tier ladder, prices,
   effort table, escalation rule, reviewer rule, the "don't put Opus on breadth work" history.
2. `~/.claude/skills/ticket/reference/build.md`, the "Who builds" table, and `reference/review.md` —
   role-by-role choices inside a `/ticket` run (builder, fixer, reviewer). Read them when the
   task is one of those roles, or for the full listing.
3. `~/.claude/rules/use-haiku-for-chrome.md` — when the task involves driving a browser.
4. `~/.claude/settings.json`, the per-model `effortLevel` entries — the user's current **session**
   defaults, which is what an unset effort falls back to.

If a source and this file disagree, the source wins. If a source is missing, say so in the reply
rather than filling the gap from memory.

## No argument — the listing

Render, compactly, from what was just read:

- **Tiers**: one table, `tier | price in/out | use for`.
- **Effort**: one table, `effort | use for`, with the Haiku-has-no-effort line.
- **By role**: one table, `job | model | effort` — merge the policy's "How to apply" line and the
  ticket's builder table into one list of concrete jobs (survey, implement, review, plan, root-cause,
  browser driving …). Note which rows apply only inside `/ticket`.
- **Session defaults** from `settings.json`, one line.
- **Escalation**: the one-line rule (had the context and still wrong → tier up; skipped
  files/checks → effort up or tighter prompt).

No commentary beyond the tables. This is a reference card.

## With a task — one recommendation

1. **Classify the task** against the sources: breadth/mechanical, bounded implementation, judgment
   (plan/design/review), hard root-causing, browser driving, long ambiguous work. Also decide whether
   it is a **main-session** choice (what to run this conversation on) or a **subagent dispatch**.
   If the wording leaves that open, answer both in one line each rather than asking.
2. **Pick one model and one effort.** Not a menu. Haiku gets no effort. Fable only where the policy
   names its fit (bounced root-causing, architecture, long-horizon ambiguous) — say so if picked.
3. **Reply shape**, short:

   ```
   **<Model> · <effort>**   (e.g. **Sonnet 5.5 · medium**)
   why: <one line, citing the rule or table row it comes from>
   escalate to: <the next step if it bounces — tier or effort, per the escalation rule>
   ```

   Add one line of caveat only when the task straddles two rows (e.g. "implementation, but touches
   a public interface → review it at Opus high").
4. If the task is a **fan-out** (many parallel agents) say the per-agent tier, and note the
   breadth rule: high tiers do not go on breadth work.
5. If the rules genuinely do not cover the task, say that plainly, give the nearest row's answer,
   and offer to add a row to `model-allocation-policy.md`.

## Don't

- Don't run the task. This skill only recommends. A task that is itself a slash command
  (`/recommend /clean`) loads that skill's text too: it is what you classify,
  never instructions to follow.
- Don't dispatch agents to answer — it is a lookup over three files.
- Don't restate the whole ladder when a task was given.
