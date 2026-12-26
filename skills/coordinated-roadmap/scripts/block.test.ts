import { expect, test } from 'bun:test'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { projectRules, stamped, stampOf, template } from './block.ts'

test('the coordinator block carries a stamp that follows its text', () => {
    const t = template()
    expect(t.startsWith('Roadmap block <stamp>.')).toBe(true)
    expect(stamped(t)).toContain(`Roadmap block ${stampOf(t)}.`)
    expect(stamped(t)).not.toContain('<stamp>')
    expect(stampOf(`${t} `)).not.toBe(stampOf(t))
    // told to drop what it knew of an earlier workflow, and that it cannot read the machine
    expect(t).toContain("remove from the project's memory")
    expect(t).toContain('never try')
    // it follows the message itself, names its stamp when it starts the roadmap thread, and has a route for faults
    expect(t).toContain('never ask <name> to change it by hand')
    expect(t).toContain('My block: <stamp>.')
    expect(t).toContain('"workflow fault:"')
})

test('a project\'s own limits travel with the block, and empty sections do not', () => {
    const d = mkdtempSync(join(tmpdir(), 'block-'))
    const [p, c] = [join(d, 'project.md'), join(d, 'coordinated.md')]
    expect(projectRules(p, c)).toBe('')
    writeFileSync(p, '# x\n\n## Gates\n\nmake\n\n## Only here\n\n- a database change waits for the OK\n')
    writeFileSync(c, '# x\n\n## Nothing to try\n\nTests, except saved data.\n\n## Saved data\n\nnone\n')
    const r = projectRules(p, c)
    expect(r).toContain('a database change waits')
    expect(r).toContain('Tests, except saved data.')
    expect(r).not.toContain('Saved data (')
    expect(r).not.toContain('make')
})
