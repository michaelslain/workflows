import { expect, test } from 'bun:test'
import { alike, pairKey, replaced, type Item } from './repeats.ts'

const item = (ticket: string, n: number, text: string): Item => ({ ticket, n, text })
const house = 'weak spot, keep out of public text until fixed'
const others = [
    'the sidebar remembers its width (from: chat)',
    'a table row keeps its height while it is edited (from: chat)',
    `${house}: a link in a folder is followed by an export (from: t3)`,
    `${house}: the error log names a hidden file (from: t4)`,
    `${house}: a command started by a script counts as the person's (from: t5)`,
]

test('an item written a second time with more to it is named, and unrelated ones are not', () => {
    const open = [
        item('T1', 1, 'note writes and helper cleanup should be run on Windows (from: a-branch)'),
        item('T2', 3, 'Note writes and helper cleanup should be run on Windows; the step has never run; done when a run is green (from: chat)'),
        ...others.map((t, i) => item('T3', i + 1, t)),
    ]
    expect(alike(open, []).map(p => [p.a.ticket, p.a.n, p.b.ticket, p.b.n])).toEqual([['T1', 1, 'T2', 3]])
})

test('a house wording that many items share does not make two of them alike', () => {
    expect(alike(others.map((t, i) => item('T3', i + 1, t)), [])).toEqual([])
})

test('the same text twice is alike, whatever its source', () => {
    expect(alike([item('T1', 1, 'dark mode (from: chat)'), item('T2', 1, 'dark mode (from: t1)')], [])[0].score).toBe(1)
})

test('an item that says it replaces an open one names it; one that is closed or absent is not', () => {
    const a = item('T1', 1, 'old wish')
    const b = item('T1', 2, 'new wish, replaces item 1 (from: chat)')
    const c = item('T2', 1, 'replaces T1 items 1 and 2; and more')
    expect(replaced([a, b, c]).map(r => [r.by.ticket, r.by.n, r.old.ticket, r.old.n])).toEqual([
        ['T1', 2, 'T1', 1],
        ['T2', 1, 'T1', 1],
        ['T2', 1, 'T1', 2],
    ])
    expect(replaced([b])).toEqual([])
    expect(replaced([a, item('T1', 2, 'a cron that replaces its own file with a link')])).toEqual([])
})

test('a pair has one key both ways round, sources left out', () => {
    expect(pairKey('a (from: chat)', 'b')).toBe(pairKey('b (from: t2)', 'a'))
})
