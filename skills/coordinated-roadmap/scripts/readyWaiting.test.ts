import { expect, test } from 'bun:test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readyWaiting } from './capacity.ts'

test('ready tickets that do not start are said once after ten minutes, with what limits them', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'rw-')), 'w.json')
    const r = { start: 0, ready: ['T1', 'T2'], held: null, limits: [{ n: 3, why: 'memory' }, { n: 0, why: "the project's maxTickets, 4" }], handed: {} }
    const t0 = 1_000_000_000
    expect(readyWaiting(r, t0, file)).toEqual([])
    expect(readyWaiting(r, t0 + 9 * 60_000, file)).toEqual([])
    const said = readyWaiting(r, t0 + 11 * 60_000, file)
    expect(said[0]).toStartWith("ready-waiting: 2 ready, none started for 11m // why: the project's maxTickets, 4")
    expect(readyWaiting(r, t0 + 20 * 60_000, file)).toEqual([])
    expect(readyWaiting(r, t0 + 72 * 60_000, file).length).toBe(1)
    // a start clears it, and a ticket already handed out is not waiting
    expect(readyWaiting({ ...r, start: 1 }, t0 + 73 * 60_000, file)).toEqual([])
    expect(readyWaiting({ ...r, handed: { T1: 1, T2: 1 } }, t0 + 99 * 60_000, file)).toEqual([])
})
