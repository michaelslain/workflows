---
paths:
  - "**/*.{tsx,jsx,css,scss,svelte,vue}"
---

# One Module One Importer

_A component's stylesheet is imported by exactly ONE component. A second importer means a missing component: extract it and import THAT, never the stylesheet_

- Every component has a colocated `<Component>.module.css` (or `.module.scss`) whose only importer is that component. A bare side-effect import of someone else's module is the same fault.
- A second component wants those styles → import the component. None exists → extract it, with its own stylesheet, and have both callers compose it. **Never copy the stylesheet**; extract, or leave it and report it.
- **Exactly two kinds of stylesheet: one `global.css`, and component modules.** No second global file, and no CSS `@import` (it hoists and reorders precedence). Tokens, reset, content rules, icons and library themes are commented sections of `global.css`.
- **What belongs in `global.css`:** design tokens, the element reset, typography and content rules, icon faces, classes written into runtime-generated HTML, theming of third-party plain-DOM libraries (CodeMirror, xterm, ProseMirror), and print, export or injected CSS. Say which applies when you leave a rule there.
- **Everything else is a component**, text included. A shared `.btn` family means `Button` lacks a prop; your own imperative widget is a component nobody wrote.
- Auditing: any other `.css` file, or a module with more than one importer, is a finding.

**Why:** one stylesheet, one owner, one importer makes a component something you can move, delete or reuse. Hashed class names fail silently when shared as strings. Related: [[code-style-and-project-structure]], [[storybook-is-the-visual-surface]].

Examples and history: `~/.claude/rule-notes/one-module-one-importer.md`
