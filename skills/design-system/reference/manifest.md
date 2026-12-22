# The manifest — `governance:` in DESIGN.md

The skill is project-agnostic because every project carries a small manifest saying where its
system lives. It is a `governance:` block in the YAML frontmatter of `DESIGN.md` at the repo
root, above the prose that describes the look. No `DESIGN.md` → [setup.md](setup.md) first.

Every path is relative to the repo root. Globs are minimatch-style (`**`, `*`, `[A-Z]`).

```yaml
governance:
  framework: solid                 # solid | react | vue | svelte | other — decides framework-only checks
  source: [app/src]                # roots scanned for components and stylesheets
  components:
    match: "**/[A-Z]*.tsx"         # a component FILE is a PascalCase .tsx under a source root
    exclude: ["**/*.stories.tsx", "**/*.test.tsx", "**/_*"]
  stylesheets:
    match: "**/*.module.css"       # component stylesheets; also .module.scss
    importersExempt: ["**/*.stories.*", "**/*.test.*", "**/_*"]   # may import any stylesheet
  tokens:
    files: [app/src/styles/tokens.css, core/src/theme/tokens.ts]  # where tokens are DEFINED
    use: "var(--"                  # what a token REFERENCE looks like inside a stylesheet
  global: [app/src/styles/**, app/src/App.css]   # the global layer: exempt from token + importer checks
  externalClasses: ["bismuth-*"]   # classes built OUTSIDE the bundler, so :global() is the only spelling
  primitives:
    dir: app/src/ui                # the primitive set; files here may use bare elements
    elements:                      # bare element → the primitive that replaces it
      p: Text
      span: Text
      h1: Heading
      h2: Heading
      h3: Heading
      h4: Heading
      h5: Heading
      h6: Heading
      button: Button
      input: Field
      textarea: Field
      select: Field
      label: Label
  stories:
    sibling: "{name}.stories.tsx"  # {name} = component basename; must sit beside the component
    exempt: [app/src/index.tsx]    # components that genuinely cannot mount (boot files, native shims)
  checks:                          # every check defaults to true; list only what you turn off
    hardcodedFontSize: false
```

## What each check reads

| check | true when | exempt |
|---|---|---|
| `storyCoverage` | a component file has no `{name}.stories.tsx` beside it | `stories.exempt` |
| `oneImporter` | a component stylesheet is imported by ≠ 1 non-exempt source file, or its one importer is not its namesake (`Foo.module.css` ← `Bar.tsx`) | `global`, `stylesheets.importersExempt` |
| `hardcodedColor` | a colour property in a component stylesheet holds a literal (`#`, `rgb(`, `hsl(`, `oklch(`, named colour) instead of `tokens.use` | `global`, `tokens.files`; `transparent` `currentColor` `inherit` `none` |
| `hardcodedFont` | `font-family:` in a component stylesheet without `tokens.use` | same |
| `hardcodedFontSize` | `font-size:` with a `px`/`rem`/`em`/`pt` literal | same |
| `hardcodedRadius` | `border-radius:` with a length literal | same |
| `bareElement` | JSX `<p>` `<span class…>` `<h1>`… `<button>` `<input>` `<label>` in a component outside `primitives.dir`, for an element listed in `primitives.elements` | `primitives.dir`; elements not in the map |
| `propsDestructure` | `framework: solid` and a component signature destructures props, or `const { … } = props` at the top level of the component | react/vue/svelte/other |
| `ignoreReason` | a `design-system-ignore <check>` comment has no reason after the colon | — |
| `globalReach` | a component stylesheet reaches a class it does not own via `:global(.foo)` | `global`, `tokens.files`, `externalClasses` + the built-in plain-DOM library list |
| `oneGlobalFile` | `global` resolves to more than one stylesheet — the layer is split | — (one finding per project, not per file) |
| `shapeStyle` | a stylesheet covered by a `shape:` rule matches the rule's `pattern` (a drawn border, say) | per-line `design-system-ignore shapeStyle: <why>` |
| `shapeSource` | a TS/JS/TSX file covered by a `shape:` rule matches the rule's `pattern` (a forbidden icon name, say) | per-line `design-system-ignore shapeSource: <why>` |

`externalClasses` is a list of class-name globs whose DOM is built outside the bundler's view — a
plain-DOM library, or a class written into a runtime-generated HTML string. There a hashed local can
never land, so `:global()` is the only spelling available and `globalReach` must not flag it. The
list **adds to** a built-in set of the common libraries (`cm-*`, `xterm*`, `ProseMirror*`,
`milkdown*`, `univer-*`, `leaflet-*`, `maplibregl-*`, `mapboxgl-*`, `ql-*`, `fc-*`, `tox-*`,
`monaco-*`, `ag-*`), so a repo declares only its own runtime prefix.

**`oneGlobalFile` exists because the global layer is a decision, not a directory.** The target
shape is one global stylesheet plus N `<Component>.module.css`, and every other `.css` file has a
name: a component nobody extracted, or a section that was filed as a file. Merging the second kind
costs a comment heading and removes a real hazard — CSS `@import` **hoists**, so a rule moved out to
a sibling file changes precedence with nothing to report it. The finding is emitted once for the
project, since the shape of the layer is one decision and N copies of the same sentence help nobody.

**`globalReach` exists because `oneImporter` counts IMPORT STATEMENTS.** A component that reaches
another component's classes without importing anything is invisible to it, and if those classes sit
in a file listed under `global:`, they are invisible to every other check too — the two exemptions
compose into a blind spot big enough to hide a design system's worst debt. A repo can
show zero findings while a third of its stylesheets restyle one primitive's classes through
`:global()`: every one is a component nobody extracted or a prop nobody added.

Colour properties: `color` `background` `background-color` `background-image` `mask-image` `border`
`border-color` `border-top`/`right`/`bottom`/`left` (the bare directional shorthand, not just its
`-color` longhand) `outline` `outline-color` `fill` `stroke` `box-shadow` `text-shadow`
`text-decoration-color` `caret-color` `accent-color`, and any custom property (`--foo: …`) — a
component that stashes a colour in a local custom property instead of a real token still gets
caught, since the value still has to look like a colour to be flagged. A `tokens.use(…)` call
(default `var(--…)`) is stripped whole — call and fallback together — before the remainder is
checked, so `color-mix(in oklch, var(--ink) 50%, transparent)` still passes (the token call is
gone, "transparent" is a safe keyword) but `box-shadow: 0 0 0 1px var(--border), 0 2px 4px
rgba(0,0,0,0.3)` now fails — the `rgba(...)` sits OUTSIDE any token call, in a sibling value of the
same declaration, and only a literal genuinely inside a token call's own fallback is excused.
`hardcodedRadius` reads `border-radius` and every longhand corner
(`border-top-left-radius` etc), not just the shorthand. `hardcodedColor`/`Font`/`FontSize`/`Radius`
now also scan the `global` layer (a plain `.css`/`.scss` file matched by `global`, not just
`stylesheets.match`) — a token *definition* is still exempt via `tokens.files`, but the rest of the
global layer (reset, content, icon faces …) is not.

## Per-line exemption

A comment reading `design-system-ignore <check-id>: <reason>` — in `//`, `/* */`, or a JSX
`{/* */}` — on the **same line** as a finding, or the line **directly above** it, exempts that one
line from that one check only. Other findings on the same line, or the same check on a different
line, are unaffected. Both placements read the same either way — pick whichever sits more
naturally: a one-line comment directly above the declaration it exempts, or appended after an
existing same-line comment.

```css
.legacy { color: #fff; } /* design-system-ignore hardcodedColor: matches a printed swatch exactly */
```

```tsx
// design-system-ignore bareElement: a one-off migration shim, delete with BISM-482
const Shim = () => <button onClick={legacySubmit}>Go</button>
```

**The directive is only read inside an actual comment** — a `//`/`/* */`/`{/* */}` span, never
inside a string or template literal. `const note = 'design-system-ignore hardcodedColor: …'` is
prose about the mechanism, not an exemption, and is ignored exactly like any other string content.

**An unknown check-id is itself a finding**, same as a missing reason (`ignoreReason`) —
`design-system-ignore` is validated against the real check names (the table above); a typo'd or
retired check name exempts nothing (the underlying finding, if any, still fires) and is flagged so
it doesn't sit in a file silently doing nothing.

**A missing reason is itself a finding** (`ignoreReason`) — `design-system-ignore hardcodedColor`
with no `:` at all, or with an empty/whitespace-only reason after the colon, exempts nothing (the
underlying finding still fires) and adds its own `ignoreReason` finding on that line. This keeps a
bare "ignore" comment from being a free pass: every exemption has to say why. A baseline-ratchet
entry (see [setup.md](setup.md)) is debt with no comment required; this per-line comment is for a
genuine, permanent exemption you want visible in the file itself.

## Detection defaults

`manifest.mjs --detect` proposes a block when there is none: `framework` from `package.json`
dependencies; `source` from workspaces' `src/` dirs; `tokens.files` from any file named
`tokens.*`; `global` from directories named `styles/` plus a root `App.css`/`globals.css`/`index.css`;
`primitives.dir` from a dir named `ui/`, `primitives/` or `components/ui/`; `stories.sibling` from
the existing story pattern; `primitives.elements` from the primitive files found (`Text.tsx` → `p`,
`span`; `Heading.tsx` → `h1`–`h6`; `Button.tsx` → `button`; `Field.tsx`/`Input.tsx` → `input`
`textarea` `select`; `Label.tsx` → `label`). A detected block is a proposal: read it, correct it,
then it is the manifest.

## `shape:` — rules about what the UI looks like

The token and structure checks cannot see a design rule such as "no drawn box around this surface".
A project declares those in a `shape:` map under `governance:`, one named rule per entry:

```yaml
governance:
  shape:
    typedGridBox:                    # rule name: shown in every finding
      files: ["app/src/bases/Kanban*.module.css"]   # globs the rule covers
      exclude: ["**/*.stories.*"]    # optional: globs removed from `files`
      pattern: "(?<![\w-])outline\s*:\s*(?!none\b)[^;}]+"   # JS regex source, matched with comments blanked
      flags: "i"                     # optional: any of i m s u (g is always on)
      reason: "the typed grid draws edges with glyphs, not CSS boxes"   # appended to the message
```

- A rule needs `files` and `pattern`; a missing one or an invalid regex throws when the manifest loads.
- The pattern runs over the whole file with comments blanked, so prose never matches; it should not span lines.
- A match in a `.css`/`.scss` file is a `shapeStyle` finding; in a `.ts`/`.tsx`/`.js`/`.jsx` file a `shapeSource` finding. Turn either off under `checks:`.
- `design-system-ignore shapeStyle: <reason>` (or `shapeSource`) on the line, or the line above, exempts one match, like every other check.
- Both are `error` severity, so they gate and can be baselined.
- Quote the `pattern` in double quotes: the YAML subset keeps backslashes as written, so write regex escapes once (`\b`, `\s`). 
- Keep the rule list generic: the skill hardcodes no path, the manifest names every one.
