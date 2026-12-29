---
paths:
  - "**/*.{ts,tsx,js,jsx,mjs,css,scss,py,swift,rs}"
---

# Code Style And Project Structure

_Formatting values, and how frontend apps get componentized: everything is a component down to text, PascalCase files with a colocated SCSS module, no `src/` wrapper_

**A config or convention committed in the repo always wins over these defaults.** Read `.prettierrc`, `biome.json`, `.editorconfig` and existing file names before writing in an unfamiliar project.

## Formatting

No semicolons, single quotes, 4-space indent, `x => x` without parens, spaces inside braces. The source is `~/Documents/dev/.prettierrc`; projects under `~/Documents/dev` inherit it, so never copy it in. Elsewhere (`~/.claude` included) apply the values by hand or pass `--config`.

**No `prettier --write` on an existing file** unless `git show HEAD:<f> | bunx prettier --stdin-filepath <f> --check` passes: it rewraps the whole file. Match the surrounding code by hand.

## Idioms (React; Solid projects follow their own CLAUDE.md)

- **`export default`** for a module with one obvious export. Named exports for utility files and names a framework mandates (`metadata`, `GET`).
- **An `FC<Props>` arrow const**, props destructured in the signature, plus an exported `type <Component>Props`, even when nothing imports it: exactly two exports per component file.

```tsx
export type TextProps = { children: React.ReactNode; className?: string }

const Text: FC<TextProps> = ({ children, className }) => { ... }

export default Text
```

- **`type`, not `interface`**: mutually exclusive props need a union. Beware that `&` turns a conflicting key into `never` silently.
- **Prop spread shorthand** when a value is a variable of the same name: `<Input {...{ value, onChangeText }} />`. For two or more props, or a single name longer than about five characters; never for an expression.

## Structure (the reference is `~/Documents/dev/portfolio`)

- **One component per file**, PascalCase filename matching the export, stylesheet colocated and named after it. Utilities, hooks and logic modules are camelCase.
- **Break things down further than feels necessary.** "Is this big enough to extract?" is yes.
- **Even text is a component.** Pages use primitives (`Text`, `Heading`, `Button`, `Input`, …), never raw `<p>` or `<h1>` with a class. Build them first; a missing one is added. Each takes an optional `className` merged onto its root; variants are props (`Heading level={2}`), not new files.
- **Next projects have no `src/`**: `app/` (routes only), `components/`, `lib/`, `public/` and the rest are siblings at the root.
- **SCSS modules by default** for a new project; a repo that chose Tailwind or plain CSS keeps it. Never two styling systems in one repo.
- **Logic lives in plain `.ts` modules** with no framework imports. Route and page files only fetch and hand the result to a component that owns the markup.

## Reach through the tree, not through the DOM

A component never asks the DOM what happened inside it. No `closest('.class')` or `classList` check against a class name: module classes are hashed, so it matches nothing, silently. The child claims its event with `stopPropagation`, separately for `onClick`, `onPointerDown` and `onDblClick`; wrap trailing controls in one element that stops all three. An element you hold a ref to gets a signal and a `classList` prop.

Fine as they are: tag selectors (`closest('input, button')`), `data-` attributes, third-party plain-DOM libraries, and classes on `<html>`.

Examples and history: `~/.claude/rule-notes/code-style-and-project-structure.md`
