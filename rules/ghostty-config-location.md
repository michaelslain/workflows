---
paths:
  - "**/*ghostty*"
  - "**/*ghostty*/**"
---

# Ghostty Config Location

_Ghostty's config file lives in Application Support, not `~/.config/ghostty`_

The Ghostty config file on this machine is at:

```
~/Library/Application Support/com.mitchellh.ghostty/config.ghostty
```

`~/.config/ghostty/config` does not exist here — don't check it first.

**Reload:** Cmd+Shift+, reloads config live for most settings, but font changes have not
reliably taken effect that way. Force quit and relaunch to be sure:

```
pkill -x ghostty && open -a Ghostty
```

**The `ghostty` CLI** is `/Applications/Ghostty.app/Contents/MacOS/ghostty`; `~/.zshrc` puts that
folder on PATH (added 2026-10-15). The Claude Code `!` prompt does not read `~/.zshrc` and cannot
draw the interactive `+list-themes` browser — send the user to a real Ghostty tab. Never symlink it
into `/opt/homebrew/bin` or any shared bin dir to make it resolve there; the user, 2026-10-15:
*"wait remove that symlink wtf is that for"*.

**Useful Ghostty CLI checks:**
- `ghostty +validate-config --config-file="<path above>"` — validates syntax, exit 0 = OK
- `ghostty +list-fonts` — lists every font family/style Ghostty's font engine (CoreText) can see, useful for confirming an installed font's exact family name before setting `font-family`
