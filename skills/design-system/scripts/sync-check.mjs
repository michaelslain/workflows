#!/usr/bin/env node
// Compare a repo's installed design-system gate against this skill's scripts, byte for byte, and
// with --write copy the skill's over the repo's. The repo's gate runs the same comparison on every
// run, so a copy edited by hand, or left behind after a skill edit, fails there.
//
//   node sync-check.mjs --root <repo> [--dir scripts/designSystem] [--write]
//
// Exit 0: in sync (or no installed gate found: says so). Exit 1: drift, one line per file.
// --write copies skill → repo, never the other way; with --dir it installs into a folder that has
// no copy yet.
import { readFileSync, existsSync, readdirSync, mkdirSync, copyFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const argv = process.argv.slice(2)
if (argv.includes('--help')) {
    console.log('node sync-check.mjs --root <repo> [--dir <installed dir>] [--write]')
    process.exit(0)
}
const arg = (n, d) => {
    const i = argv.indexOf(`--${n}`)
    return i >= 0 && argv[i + 1] ? argv[i + 1] : d
}
const root = arg('root', '.')
const write = argv.includes('--write')
const skill = dirname(fileURLToPath(import.meta.url))

const candidates = [arg('dir'), 'scripts/designSystem', 'designSystem', 'tools/designSystem'].filter(Boolean)
const installed = candidates.map(c => join(root, c)).find(d => existsSync(join(d, 'checks.mjs'))) ?? (write && arg('dir') ? join(root, arg('dir')) : undefined)
if (!installed) {
    console.log(`no installed design-system gate under ${root} (looked in ${candidates.join(', ')})`)
    process.exit(0)
}

// skill file → installed file; run-gate.mjs is installed as gate.mjs (reference/setup.md)
const pairs = [
    ['checks.mjs', 'checks.mjs'],
    ['run-gate.mjs', 'gate.mjs'],
    ...readdirSync(join(skill, 'lib')).map(f => [`lib/${f}`, `lib/${f}`]),
]
let drift = 0
for (const [from, to] of pairs) {
    const a = join(skill, from)
    const b = join(installed, to)
    const same = existsSync(b) && readFileSync(a).equals(readFileSync(b))
    if (same) continue
    drift++
    if (write) {
        mkdirSync(dirname(b), { recursive: true })
        copyFileSync(a, b)
        console.log(`synced   ${to}  (from skill ${from})`)
    } else {
        console.log(`${existsSync(b) ? 'DRIFT  ' : 'MISSING'}  ${to}  vs skill ${from}`)
    }
}
if (!drift) console.log(`in sync: ${installed} (${pairs.length} files)`)
else if (!write) console.log(`${drift} file(s) differ — the skill is the source; re-run with --write, then commit the repo copy`)
process.exit(drift && !write ? 1 : 0)
