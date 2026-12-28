# Never Auto Open Browser Tabs

_No tool an agent starts may open a browser tab or show an app on the user's screen, unless the user explicitly asked in that message to have something opened_

- Storybook: `storybook dev -p <port> --no-open` (`bun run storybook -- -p <port> --no-open`). Vite: no `--open`. Check the project's script for a baked-in one. Set `BROWSER=none` as well, always.
- Put this in every dispatch that starts a server, and in the plan's `## Rules for builders`.
- Never edit the project's own script for this: when the user runs it, the tab is wanted.
- Tabs already open → leave the servers running; suppress it on later starts and tell running agents.
- **An app counts too.** A test copy of a desktop app, or a small program that makes a window, starts with no Dock icon, no window on the screen and without coming to the front; off screen alone is not enough. It is started with `bun ~/.claude/skills/roadmap/scripts/hidden.ts run -- <binary>`, which kills it the moment it can be seen; one start that ends unseen comes before any loop. A check that needs it seen asks the user first. In a dispatch that may start one, say so.

**Why:** tabs and app windows steal focus on the user's own machine, and agents verify with headless Chrome. Related: [[storybook-is-the-visual-surface]].

Examples and history: `~/.claude/rule-notes/never-auto-open-browser-tabs.md`
