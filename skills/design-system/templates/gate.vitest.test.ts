// design-system gate — installed by ~/.claude/skills/design-system (reference/setup.md)
// Fails when a component stylesheet uses a literal instead of a token, a stylesheet has more
// than one importer, a component has no story, or (solid) props are destructured. Accepted
// debt lives in design/baseline.json; exemptions live in DESIGN.md's governance block.
import { describe, it, expect } from 'vitest'
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const gate = join(root, 'scripts', 'designSystem', 'gate.mjs')
const baseline = join(root, 'design', 'baseline.json')

describe('design system', () => {
    it('has no findings outside the baseline', () => {
        const args = [gate, '--root', root]
        if (existsSync(baseline)) args.push('--baseline', baseline)
        const r = spawnSync('node', args, { encoding: 'utf8' })
        if (r.status !== 0) console.log(r.stdout + r.stderr)
        expect(r.status).toBe(0)
    })
})
