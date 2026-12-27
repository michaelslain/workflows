---
paths: any
when: the change does something: a command, a screen, a setting, a file it reads or writes
---

# Try to break it

Uses the change the way a careless person does, on the running thing and not in a unit test.

1. **Name every way in**: each command, button, key, menu row, file and setting the diff adds or changes.
2. **Write the list before running anything**, one line per try, from the rows that fit:

   | kind | tries |
   |---|---|
   | input | empty, one character, very long, thousands of rows, emoji and accents, a path with spaces and `#`, a number where a word goes, markup and quotes |
   | order | the same thing twice, twice at once, undo and redo, the last step first |
   | stopping | Escape or Ctrl-C halfway, closing the window or tab, the process killed during a write |
   | surroundings | the file missing, read-only or changed by something else meanwhile; no network; no permission; a slow answer |
   | switches | the setting off, its other values, an old or broken settings file |
   | around it | the features that share its code or its screen still do what they did |

   Add what this change invites that no row names. That line is usually the one that finds something.
3. **Run each one** on throwaway data, never the user's. Watch what is saved on disk as well as what is shown.
4. **Judge each result**: it did the right thing, or it refused with words a person can act on. A crash, a hang, a
   lost or half-written file, silence, or an internal error on screen is a finding.

A finding is fixed in this ticket (Repeat), with a test that fails without the fix.

**Say:** `break it: <n> tries over <ways in>; broke: <what, or nothing>; fixed: <what>; not tried: <what and why>`
