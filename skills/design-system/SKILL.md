---
name: design-system
description: Use when a change touches a project's UI (a ticket loads it then), or when the user talks about how something looks or should look - "this looks off", "tighten the spacing", "explore", "give me options", "more like b", "here is some inspiration", "does everything use the primitives", "polish the whole app", "change the look" - or wants a design-system gate set up in a repo.
---

# design-system

How UI gets designed and changed in a project that has a design system: from its component
catalogue, checked by one gate, looked at before and after, and explored as working prototypes
when the answer is a matter of taste. There are no commands. `/ticket` loads this skill when a
change touches the project's UI files, and the user can ask in plain words at any time.

A project's system lives in three committed files:

| file | holds |
|---|---|
| `DESIGN.md` | the look, its named rules and standing rulings, and the `governance:` block the gate reads ([reference/manifest.md](reference/manifest.md)) |
| `design/catalogue.md` | every component, one line each, written by the gate |
| `design/baseline.json` | debt the gate accepts for now; it only shrinks |

No `DESIGN.md`, or one without `governance:` → [reference/setup.md](reference/setup.md) first.

## Before any UI edit

1. Read `DESIGN.md`, `design/catalogue.md` and [reference/constraints.md](reference/constraints.md).
2. Compose what the catalogue lists. A box, rule, prompt, bracket or fill is drawn by its component,
   never by a new `border`, `background` or `box-shadow` in a stylesheet. A part the catalogue
   lacks is added to the component folder first, with a story.
3. A builder you hand UI work to starts blank: its brief carries the three paths above and the
   constraints that apply, as text.

Reading these is not using them: a design drawn freehand after reading the catalogue is the fault
this skill exists to stop.

## Pick the lowest rung the words allow

| rung | the change | may touch | needs the user |
|---|---|---|---|
| 1. values | spacing, alignment, a state, an overflow, a swap to a component that exists | values, and which existing components are used | no |
| 2. parts | a new component, variant, prop or token; an extraction; a new surface built from the catalogue | the component folder, the token file, stories | no, unless how it looks or works is a real choice: then prototypes |
| 3. the look | a token's value, the palette, the type, a surface concept, a rule in `DESIGN.md` | everything | yes: prototypes, their pick, then `DESIGN.md` changes first |

A complaint about one control ("these inputs look off") is rung 1 or 2 on that control. A change
that would need the rung above stops and says so in one line; it never climbs by itself. Rung 3:
[reference/the-look.md](reference/the-look.md).

The work itself runs through the ticket's own plan, build and review. This skill adds what a UI
change needs on top.

## Prototypes

Words like "explore", "give me options", "what could this look like", and any rung where the
look or the way a person uses it is a real choice: four working variants in one story, side by
side, then "build b" or "more like b with c's header". Rounds are logged so any session continues
them. Inspiration (a folder, an image, a board) is read into one line per image first. All of it:
[reference/prototypes.md](reference/prototypes.md).

## Look at what changed

Before a UI change is called done or shown to the user:

```bash
bun ~/.claude/skills/design-system/scripts/look.ts --head <this checkout's Storybook> --base <main's Storybook> --changed
```

It shoots the stories the diff affects on both and prints which frames changed. The session that
made the change reads every changed and new frame, before and after, and judges it as a designer
would. No other model judges frames and nothing grades them. How to read them, and what `unseen`
and `wide` mean: [reference/look.md](reference/look.md).

## The gate

One gate, the repo's copy of this skill's checks (`node <installed dir>/gate.mjs --root .`). It
fails on:

- a literal where a token belongs, a stylesheet with a second importer, a bare element outside the
  primitives, a component without a story, a `shape:` rule of the project's own;
- a stale baseline entry (`--prune`, then commit);
- a missing or stale `design/catalogue.md` (`--catalogue`, then commit);
- a copy that differs from this skill's scripts on the machine (`sync-check.mjs --root . --write`,
  then commit).

Never edit the repo's copy: a check changes here, then is synced. One line can be exempted where it
stands with `design-system-ignore <check-id>: <reason>`; a file-level exception goes in the
manifest with its reason.

```
node ~/.claude/skills/design-system/scripts/catalogue.mjs --root .        # print the catalogue
node ~/.claude/skills/design-system/scripts/audit.mjs --root . [--target <dir>] [--json]
node ~/.claude/skills/design-system/scripts/manifest.mjs --root . [--detect]
node ~/.claude/skills/design-system/scripts/sync-check.mjs --root . [--write]
node ~/.claude/skills/design-system/scripts/ff-probe.mjs <story url> …   # one measurement in Firefox
```

## A whole-app pass

"Does everything follow the system", "polish everything", "improve the whole app":
[reference/sweep.md](reference/sweep.md). The scripts answer what can be counted, Sonnet agents
read the rest in batches, and the result is Roadmap items, not edits.

## When the user corrects a look

Fix it, then append one line to `~/.claude/workflow/design-corrections.md`:

```
<date> | <repo> | <what was shown> | <what they said, in their words> | <the rule it implies>
```

A ruling about this project's look also goes into its `DESIGN.md` in the same change, so the next
builder reads it. This skill is edited from the corrections file only when the user asks.
