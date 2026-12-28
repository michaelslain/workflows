import { expect, test } from 'bun:test'
import { fontOf, lookFaults } from './panels.ts'

const face = (file: string) => ({ file, weight: 400 })

test('a font with headings of its own stages every face under a name of its own', () => {
    const f = fontOf({ family: 'A', faces: [face('x/a.woff2'), face('x/b.woff2')], headings: { family: 'H', faces: [face('x/h.ttf')] } })!
    expect(f.faces.map(x => x.file)).toEqual(['font-0.woff2', 'font-1.woff2'])
    expect(f.headings).toMatchObject({ family: 'H', fallback: 'serif', faces: [{ from: 'x/h.ttf', file: 'font-2.ttf' }] })
    expect(fontOf({ family: 'A', faces: [face('a.woff2')] })!.headings).toBeNull()
    expect(fontOf(null)).toBeNull()
})

test('a look the page would not draw in full says what is wrong with it', () => {
    for (const fine of [null, 'graph-paper', { colors: { page: '#151c49', line: ['#fff', '#0008'] }, grid: { pitch: 16, line: '#9db6ff0d' } }]) expect(lookFaults(fine)).toEqual([])
    expect(lookFaults('blueprint')).toHaveLength(1)
    expect(lookFaults({ colors: { text: 'red', ink: '#fff' }, grid: { pitch: 2 } })).toHaveLength(4)
})
