import { expect, test } from 'bun:test'
import { GLOBAL, inBrief, inFolder, parse, touched } from './verify.ts'

const file = (paths: string, when = 'it does something') => `---\npaths: ${paths}\nwhen: ${when}\n---\n\n# X\n`

test('every global one says when it is for', () => {
    const all = inFolder(GLOBAL)
    expect(all.length).toBeGreaterThan(0)
    for (const s of all) expect(s.paths).toEqual(['any'])
})

test('a file without its top lines is refused', () => {
    expect(() => parse('x', '/x.md', '# X')).toThrow('paths:')
})

test('one is called for by the files the change touches, and `any` never is', () => {
    const skills = [parse('cli', 'a', file('cli/**, core/run.ts')), parse('any', 'b', file('any'))]
    expect(touched(skills, ['cli/src/a.ts']).map(s => s.name)).toEqual(['cli'])
    expect(touched(skills, ['core/run.ts']).map(s => s.name)).toEqual(['cli'])
    expect(touched(skills, ['app/x.ts'])).toEqual([])
})

test('a brief carries them to a cloud thread', () => {
    const brief = `# T1: x\n\npaths: not this\n\n# Verify skill: cli\n\npaths: cli/**\nwhen: a command\n\n## Do it\n\n# Another section\n`
    expect(inBrief(brief)).toEqual([{ name: 'cli', at: 'the brief, "# Verify skill: cli"', paths: ['cli/**'], when: 'a command' }])
})
