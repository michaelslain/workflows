# Constraints every builder carries

Put this file's path, and the lines that apply as text, into every brief for UI work. A builder
starts blank: no rule, memory or project note reaches it unless the brief holds it. A one-control
swap takes only the lines that apply. The project's own rulings are in its `DESIGN.md`; the brief
names that too.

- **One stylesheet, one importer.** `Foo.module.css` is imported by `Foo.tsx` and nothing else. If
  a second component wants those styles, extract a component and import the component. Never
  copy a stylesheet, never side-effect-import one, never add a second importer.
- **Everything is a component, down to text.** No bare `<p>` `<span>` `<h1>`–`<h6>` `<button>`
  `<input>` `<label>` outside the primitive dir; compose the primitive named in the manifest's
  `primitives.elements`. If no primitive fits, the primitive is missing: add it (with its
  stylesheet and story) rather than working around it.
- **Show a thing with the component the app already shows it with.** A PDF preview composes the
  PDF tab's viewer (its bar, zoom, page readout), never a lookalike pager; a scale of values (font
  size, zoom) is one `Select`, never a button per value; "make it an x" means the app's existing
  remove/close control, never a new icon in the old button; "offer more than the X icon" means
  more of that same control at its size and tone (`git show main:<file>`), never a restyle of X.
  An export (PNG, HTML, PDF, print) draws a thing as the app's editor draws it: the reference
  for a visual export bug is the app's own render, never another export format, which can share
  the defect. A new setting goes where the app keeps its settings: the default in the settings file,
  the per-item override as a row in that surface's existing settings panel, shown whole. Never a
  switch added to the working surface, never a cut-down copy of the panel.
- **Tokens, not literals.** Colour, font family, radius come from the token layer via the
  reference form in `tokens.use`. A new value that the token layer lacks gets ADDED to the token
  file as a real token; never a per-component literal, never a made-up stand-in.
- **Every component gets a story**, beside it, named `{name}.stories.tsx` (or the manifest's
  pattern), covering each declared variant, not only the default. A component with no story is
  unverified.
- **Solid projects: never destructure props.** `({ color }) =>` reads once and unsubscribes with
  no error. Take `props` whole, read `props.color` at use.
- **Optional `className` merged onto the root element** of every component, so a caller adjusts
  one instance without forking.
- **Variants are props, not files.**
- **A fix that removes an exception removes its allow-list entry too**, in the same commit: the list
  inside a pinning test, a `design-system-ignore` comment, a baseline line. A stale entry fails the
  commit gate.
- **A component added, removed or re-described rewrites the catalogue** in the same commit:
  `node <the repo's gate> --root . --catalogue`. The catalogue line is the first line of the
  component's own comment, so that line says what the component draws and any trap in using it.
- **Report, do not fix, anything outside your task's files.** A finding in someone else's file
  goes in your report as a deferred item.
- **Any server you start (Storybook, Vite) gets `--no-open` and `BROWSER=none`**.
- **Read the project's Storybook preview config before writing a story**; it already projects
  tokens and installs any fake transport. Never re-solve those per story.
- **Pass the Storybook port explicitly to every visual tool.** They default to 6006, and in a
  worktree that measures the main checkout's Storybook instead of yours.
- **A screenshot is judged as design, not as render.** "It painted" is not a pass; alignment,
  contrast and rhythm are what the frame is read for. `SKIP` and `UNSAFE` are not passes either.
- **A control that becomes an icon is judged with the whole row it joins.** The row keeps one
  pitch and one ink: no neighbour left at another strength, no wider seam where two bar regions meet.
- **A drag or drop state is judged for everything the drag adds.** Every border, box or tint that
  appears on the container being dropped on is a finding unless the design names it; passing the
  drop cue alone is not a pass.
- **Spacing and alignment are measured in the engine the user looks in** before a look is handed
  over: Chromium by default. When they say they looked in a Firefox-based browser, measure in
  Firefox too: the two engines can place a 1px line a device pixel apart in opposite directions.
  `node ~/.claude/skills/design-system/scripts/ff-probe.mjs '<story iframe url>' --wait '#storybook-root <selector>' --js '<expression returning the measurement>' --shot <png>`
  (it installs Playwright's Firefox on its first run).
- **SVG drawn by a library (a plot, a diagram) is judged at its edges and with real data**, not only
  with sample specs: the descenders of its bottom line of text, and the end labels where small
  multiples meet.
- **A surface that shows user content is judged with content from a real source file** as well as typed
  sample text, starting with an item that puts a picture before any text: raw markup, long words and
  images show only there.
- **A story of a surface driven by config uses the app's real default config**, imported from the
  source, never a hand-written stand-in: a shortened id in the story can pass while the app renders
  nothing.
- **In a table, the container's width picks one layout for every row.** A cell holding text and
  buttons never wraps by its own text length: rows that each decide leave the column ragged.
- **A control that starts something lasting (a sound, a recording, a timer) shows an on state while it
  runs**, and its story covers both states. One mark says it, not a picture plus a word, and it takes
  no room in the user's text.
- **A flicker or layout loop is checked with scrollbars that take up width.** Headless Chrome hides
  scrollbars, so a loop where a scrollbar narrows a column past a container query never shows there.
  On macOS, run the story in an off-screen WKWebView launched with `-AppleShowScrollBars Always`, and
  call its `_setWindowOcclusionDetectionEnabled:` with false before loading: otherwise the page counts
  as hidden and a probe waiting on `requestAnimationFrame` never returns.
- **A layout fix is swept over pane heights as well as widths**, on every sibling scroll container:
  a scrollbar appears by height, so a grid that holds at one height can alternate at another.
- **A fix that makes an element opaque or grows its box is judged against its neighbours.** Shoot
  every open and hover state of each element it can now cover (a popped-up face, a tooltip, a
  menu), not only the element itself.
- **An opaque box floated over prose is judged for what it cuts**: words sliced mid-letter at its edges,
  and a doubled frame where it holds a bracket button. A mask on the scroller fades the text under it
  instead, avoids both, and works on a tinted ground.
- **Design from the catalogue.** Every design, prototypes included, is composed from the components
  `design/catalogue.md` lists. A box, rule, prompt, bracket or fill is drawn by its component, never
  by a new `border`, `background` or `box-shadow` in a stylesheet; one the catalogue lacks is added
  to it, with a story, before it is used.
- **An overlay animates out before it unmounts**: keep it mounted, mark it as leaving, and unmount once
  `getAnimations()` settles.
- **Text inside an inline slot is inline**: a block text primitive inside a one-line row wraps it onto
  two lines.
- **A component's ink can overhang its box**: a scroll container around it pads by that much, or it
  shows a scroll bar.
- **Even vertical spacing is measured from capitals to baselines**, not between boxes. A block with a
  taller line box (a prose field, an 18px menu row) gives back its slack with a margin of
  `(1cap - <line height>) / 2`, never a hand-tuned gap. Set the font on the element that measures `1cap`,
  not on a wrapper: a wrapper's face leaks into `ui/Text` children, which set no family.
- **A surface mounted as its own window or root** is checked on the production
  build in its real window, not only in Storybook: the preview loads the global stylesheet that such a
  root may never import.
- **Do not run a long gate inside your own turn.** A full verify stalls past the watchdog and dies
  with your edits uncommitted. Run the scoped command, and report what the controller should run.
- Formatting: no semicolons, single quotes, 4-space indent, `x => x`. Match the surrounding file.
- Commit messages: about 50 chars, lowercase, at most three `+` parts, no prefix, no trailer.
