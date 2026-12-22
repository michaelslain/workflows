# Plan — numbered steps a cheaper model can build

Skipped only when one sentence holds the whole change; then that sentence is the plan and this
session builds it.

**Who writes it:** Opus at medium effort; high when the plan crosses several subsystems. When this
session runs on a smaller model, a planning agent writes it (`model: opus`), given the goal file,
the exploration notes and this file. Fable writes a plan only when the problem is open-ended and an
Opus plan for it was already rejected.

**Where:** `<worktree>/.claude/plans/<date>-<slug>.md`. `tk stage T<n> plan --doing "<…>" --plan <its absolute path>` writes that
path on the ticket file, so a resume finds it.

## Shape

````
# <title>

> <the goal, quoted>

started: <epoch> <iso>
ports: <base>
base: <sha the branch started from>

## Design
<only after a Brainstorm: the build in a few sentences, each of the user's answers quoted>

## Files and interfaces
<every file created or changed, and what passes between them: export names, signatures, props,
data shapes. A reader sees the whole surface before the steps.>

## Out of scope
<one line each>

## Rules for builders
<the conventions of this repo that fail silently, the commit rule (builders do not commit), the
formatting, what does not count as a pass, and the design files to read for a UI step. Written
once; every brief points here.>

## What a person sees
<for a change someone sees: per state, what the screen shows, exact labels included>

## Steps

1. [ ] <what must exist when this step is done>   (parallel: A)
   - files: <created or changed, disjoint from every other step in group A>
   - interface: <what it provides or consumes, by name>
   - proof: <the command or probe that shows it, and what its output must say>
   - builder: sonnet medium | haiku | this session

2. [ ] …

N. [ ] End to end: <the goal's words made true, used the way the goal describes, on real input>
   - proof: <one command or short script; what passes>

## State
<kept current: what is done, what is left, traps found, what still runs (server, port, pid)>

## Roadmap
<follow-ups for other tickets, one line each, ending (from: <slug>)>
````

## Rules for the steps

- **State what must exist and how it is checked, not how to write it.** The interface, the
  behaviour a test can observe, the files. Not the algorithm or the line-level edit, unless the
  step holds an exact edit for Haiku.
- **A visual step is exact**: the labels, the order, the component it is built from. An adjective
  is not testable.
- **Steps in one parallel group touch disjoint files.** When two would edit one file, put the
  shared lines in their own earlier step, or split the seam into a module both import.
- **A step never waits on another step's "final shape".** Decide the interface here, write it under
  Files and interfaces, and both steps build against it at once. A real order exists only where a
  later decision needs a measured result.
- **Every piece gets a proof**: glue included (a route, a serializer). A piece with only a manual
  check is a gap.
- **Size a step to one sitting of one builder**: a few files, one reason to exist. Twenty uniform
  edits are one step with a list, built by a Workflow script.
- **The builder is the cheapest model that can do it**: Haiku when the step holds the exact change;
  Sonnet medium for bounded building; this session for a step that needs what only it knows.
- **The last step proves the goal's own words**, not each step's proof again.

## Before building

Read the plan once as the builder who knows nothing else: every step names its files; no two
parallel steps share one; every name used is defined under Files and interfaces; the goal's every
item maps to a step. Then write the first `tk eta`.
