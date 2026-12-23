import { expect, test } from 'bun:test'
import { stamped, stampOf, template } from './block.ts'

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
