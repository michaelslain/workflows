# LSP Before Grep

_For "what calls this / is this dead", ask the language server: it knows the symbol; grep only knows the string_

For a question about a **symbol** (callers, definition, dead or not) use the `LSP` tool (`incomingCalls`, `findReferences`, `goToDefinition`, `outgoingCalls`) before grep. Grep is for text. Check whether LSP covers a need before adding a tool for it.

`No LSP server available` or "could not find a valid TypeScript installation" is usually setup, so check these before falling back to grep:
1. The server binary is missing: `npm install -g typescript-language-server typescript`, then `/reload-plugins`.
2. No `typescript` at the repo ROOT (a monorepo pinning it per workspace): add it as a root devDependency.
3. TypeScript 7.x ships no `lib/tsserver.js`: give the language server a 5.x or 6.x install even if the project builds with 7.x.

Examples and history: `~/.claude/rule-notes/lsp-before-grep.md`
