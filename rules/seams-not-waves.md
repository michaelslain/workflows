# Seams Not Waves

_Parallel steps of a plan have disjoint files and a written interface; a step never waits for another step's "final shape" of a file_

- **B needs what A produces** → write the export names, signatures, props and data shape under the plan's `## Files and interfaces` now; B builds against that in the same parallel group.
- **A and B would both edit one file** → split the shared part into a module B imports, or have the session add the shared lines before the group starts.
- **A real dependency** is only a measured result the next decision needs, or an artifact that cannot be specified before it exists.
- **Steps mostly outside a `(parallel: …)` group** mean the plan left its design to the builders: write the interfaces, then group the steps.

**Why:** a parallel group takes as long as its slowest step; steps in a row take the sum.

Examples and history: `~/.claude/rule-notes/seams-not-waves.md`
