# Setting a repo up

A repo is set up when `DESIGN.md` has a `governance:` block, the gate's copy is installed and
runs in the commit gate, and `design/catalogue.md` is committed.

## 1. `DESIGN.md`

No file: write one that describes the look as it is, from the token file, the primitives and a
few finished surfaces: the palette, type, spacing, shapes, components, and the rules a builder
must follow. The user reads it before it is committed. A file exists: leave its body alone.

## 2. The `governance:` block

```bash
node ~/.claude/skills/design-system/scripts/manifest.mjs --root . --detect
```

It prints a proposed block. Correct it against what the repo says about itself (its `CLAUDE.md`,
a styling page in its docs, the Storybook preview config) before pasting it into the frontmatter:

- `tokens.files`: every file that defines tokens, including a TS source a CSS file mirrors.
- `global`: the one global stylesheet and nothing else. A big shared stylesheet with many
  consumers (`ui.css`, `shared.css`, `components.css`) is not the global layer; it is components
  nobody extracted. Listing it exempts it from every check, so it goes in the audit as debt.
- `externalClasses`: only class prefixes built outside the bundler.
- `primitives.dir` and `primitives.elements`: the real primitive folder and which element each
  primitive replaces. The catalogue is written from this folder.
- `stories.exempt`: only files that cannot mount, each with a trailing `# reason`.

Read it back with `manifest.mjs --root .` (exit 0, values as intended). Schema:
[manifest.md](manifest.md).

## 3. Install the gate

```bash
mkdir -p scripts/designSystem
node ~/.claude/skills/design-system/scripts/sync-check.mjs --root . --dir scripts/designSystem --write
node scripts/designSystem/gate.mjs --root . --catalogue
node scripts/designSystem/gate.mjs --root . --init      # only when findings exist: writes design/baseline.json
```

The baseline is rule + file + count, never a line number. The gate fails on anything past an
entry's count and on an entry that accepts more than exists, so the file shrinks in the change
that fixes the debt (`--prune`, which only lowers). A baseline entry is debt; a real exemption
goes in the manifest.

## 4. Run it on every commit

Add a test from `templates/` (`gate.bun.test.ts` or `gate.vitest.test.ts`) where the repo's commit
gate collects tests, or add `node scripts/designSystem/gate.mjs --root .` to the gate script. Run
the repo's gate once and confirm the design-system line is in its output: a test the gate skips is
not a gate.

## 5. Tell the roadmap

In the project's overlay (`~/.claude/roadmap-projects/<slug>/project.json`), `design` names the UI
globs, the files a UI ticket reads and the check command; `roadmap/template/project.json` shows the
shape.
