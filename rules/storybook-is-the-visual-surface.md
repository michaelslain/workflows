---
paths:
  - "**/*.{tsx,jsx,css,scss,svelte,vue}"
  - "**/.storybook/**"
---

# Storybook Is The Visual Surface

_When a project has Storybook, it is THE way visual work gets verified, and Claude looks at it, never the user_

Check for it before assuming there is none (`ls .storybook */.storybook`, `find . -name "*.stories.*"`). Every visual change is rendered there and inspected before it is called done; "the diff looks correct" is not verification.

- **Every component added or meaningfully changed gets a story**, and stories are checked for drift from their components.
- **Read `preview.ts` before working around anything.** It may already inject the theme tokens. Never hardcode a stand-in for a design token: a missing one is injected globally from its real source.
- **The session that made the change reads the frames.** The design skill's `look.ts` shoots the stories a diff affects on the branch and on main and names the ones that differ; read those, before and after. No cheaper model judges a frame ([[use-haiku-for-chrome]]).
- **A running Storybook sees only the checkout it was started in.** A worktree's story needs a Storybook started there; a worktree agent without one reports its story unverified, and the controller checks after the merge.

**Match the probe to what is rendered.** DOM counts prove it mounted, not that it looks right:
- canvas: sample pixels and report the inked share;
- layout: look at the screenshot, since clipped content passes every count;
- loading: poll every ~50 ms from a cold load, once more with the CPU throttled; "Loading…" is not a passing story;
- fine detail (1px lines, joins, corners): crop at 1x and enlarge before handing it over.

**Blank render:** first check for a deliberate pause (`visibilityState`, `requestAnimationFrame`); a background tab reports `hidden`, and a canvas that pauses while hidden draws nothing.

**The user looks in the Claude app's built-in browser (Chromium)** for tickets, and sometimes in Zen (Firefox's engine). A story wrong in Zen and fine in Chrome → suspect a Blink-only CSS feature first.

Examples and history: `~/.claude/rule-notes/storybook-is-the-visual-surface.md`
