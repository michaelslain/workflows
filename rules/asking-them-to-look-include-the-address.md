# Asking Them To Look Include The Address

_Any message that asks the user to go look at something ends with the exact address, never a bare "reload" or "try it"_

When you ask the user to look at, test, reload, confirm or try anything, the exact address goes **last, bare, on its own line**: URL with port, story link, absolute path or artifact link. Two that matter → both, each labelled in three words.

- **Every time**, even if you gave it earlier: ports change and nobody scrolls back.
- It counts as asking whenever the answer needs something opened, a decision about something visual included: the story that shows it goes under the ask, not the Storybook root.
- Cannot name the address → not ready to ask.

## Verify it before pasting

`curl` it: a server you know is broken is never handed over. **A story they are asked to try is also used first, headless, the way they will use it:**
- at the pasted address, the whole Storybook page and not its `iframe.html`, in an ordinary window: what you ask about is in view without scrolling, and no interaction test shows as failed;
- with any input. Where the ask says type, paste or pick something, the story takes what they choose, not one prepared answer. When it cannot, it says so on screen before they try.

**Why:** the user runs several things at once; a bare "reload" makes them work out which one you meant. Related: [[links-go-in-chat]], [[never-auto-open-browser-tabs]].

Examples and history: `~/.claude/rule-notes/asking-them-to-look-include-the-address.md`
