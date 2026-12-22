# A whole-app pass

For "does everything follow the system", "polish everything", "improve the whole app". It ends
in Roadmap items, each small enough to be one ticket. It edits nothing itself.

## 1. Count what can be counted

```bash
node ~/.claude/skills/design-system/scripts/sync-check.mjs --root .
node ~/.claude/skills/design-system/scripts/audit.mjs --root . --json --out .claude/design/sweep/audit.json
```

Never re-derive these by search. Say how many components have no story: those are unseen by
everything below.

## 2. Structure, read by Sonnet

Agents with `model: sonnet`, `effort: high`, read-only, each given the audit JSON, the manifest and
the catalogue, one question each, citing `path:line`, and told not to repeat the script findings:

1. **Reimplemented parts**: an element outside the primitive folder doing a primitive's job.
2. **Story completeness**: a declared variant no story renders.
3. **Unification**: components doing one job two ways (two row layouts, two empty states, a chip
   rebuilt locally, one role spaced two ways). For each group: the members, what differs, the
   winner and why, the call sites affected.

On a large repo the components are split by surface so every one is covered; nothing is sampled
and called a sweep.

## 3. The look, read by Sonnet in batches

```bash
bun ~/.claude/skills/design-system/scripts/look.ts --head <storybook> --all --out .claude/design/sweep/frames
```

Split the frames by surface into batches of about 25. One agent per batch (`model: sonnet`,
`effort: high`) reads its frames against the checklist in [look.md](look.md) and the project's
`DESIGN.md`, and returns findings as `story id | what is wrong, in words a user would recognise |
broken, inconsistent or finish`. Haiku reads no frames. The main session reads the frame behind
every `broken` finding itself before it is kept.

A finding is kept only when it names something specific (a misalignment, two gaps for one role, a
missing state, low contrast, a clipped label). "Could feel more refined" is not one.

## 4. Group by fix, then add to the Roadmap

Group by what the fix is, not by where it was seen: a stylesheet reaching into another's classes, a
unification group and a visual inconsistency are often one missing component seen three ways. Each
group is one Roadmap item written as a goal, with the rung it needs. A group that needs rung 3 is
one line to the user instead.

Report: the counts by kind, the unseen count, the items added, and what was looked at and judged
not a finding.
