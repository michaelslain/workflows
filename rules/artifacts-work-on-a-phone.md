---
paths:
  - "**/*.html"
  - "**/coordinated.json"
---

# Artifacts Work On A Phone

_Every artifact page (a dashboard, a report, a project's own panel) works at phone width, and is looked at there before it is called done_

- **Narrow first:** at 390px wide nothing is clipped, nothing overlaps, the page never scrolls sideways, and text is no smaller than on a computer. Columns stack; a wide table or figure scrolls inside its own box.
- **Touch:** anything dragged or zoomed with a mouse also works with one finger and a pinch, and never traps the page's own scroll.
- **A page that must fit one screen on a computer** may scroll on a phone.
- **Check it headless at 390x844 and at a computer size, light and dark,** and read the pictures yourself, before saying it is done.
- A panel drawn inside a roadmap dashboard reads `data-phone` on its host and adapts; the shell does not fix a panel that is too wide.

**Why:** the user opens these on their phone as often as at their desk.
