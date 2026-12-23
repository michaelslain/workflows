import { expect, test } from 'bun:test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readyWaiting } from './capacity.ts'

test('ready tickets that do not start are said once after ten minutes, with what limits them', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'rw-')), 'w.json')
    const r = { start: 0, ready: ['T1', 'T2'], held: null, limits: [{ n: 3, why: 'memory' }, { n: 0, why: 'memory: 1 GB free' }], handed: {} }
    const t0 = 1_000_000_000
    expect(readyWaiting(r, t0, file)).toEqual([])
    expect(readyWaiting(r, t0 + 9 * 60_000, file)).toEqual([])
    const said = readyWaiting(r, t0 + 11 * 60_000, file)
    expect(said[0]).toStartWith("ready-waiting: 2 ready, none started for 11m // why: memory: 1 GB free")
    expect(readyWaiting(r, t0 + 20 * 60_000, file)).toEqual([])
    expect(readyWaiting(r, t0 + 72 * 60_000, file).length).toBe(1)
    // all the places the user allows are full: quiet
    expect(readyWaiting({ ...r, limits: [{ n: 0, why: "the project's maxTickets, 3" }] }, t0 + 200 * 60_000, file)).toEqual([])
    // a start clears it, and a ticket already handed out is not waiting
    expect(readyWaiting({ ...r, start: 1 }, t0 + 73 * 60_000, file)).toEqual([])
    expect(readyWaiting({ ...r, handed: { T1: 1, T2: 1 } }, t0 + 99 * 60_000, file)).toEqual([])
})

test('a block that changed under a running thread is said until it is sent', async () => {
    const { blockNote } = await import('./capacity.ts')
    const file = join(mkdtempSync(join(tmpdir(), 'bl-')), 'sent')
    expect(blockNote('aaaa1111', file)).toEqual([])
    expect(blockNote('aaaa1111', file)).toEqual([])
    expect(blockNote('bbbb2222', file)[0]).toStartWith("block: the coordinator's block changed (aaaa1111 to bbbb2222)")
    expect(blockNote('bbbb2222', file).length).toBe(1)
})

test('usage readings never fall inside one week', async () => {
    const { rising } = await import('./usage.ts')
    const r = (pct: number, resetsAt = 'w1') => ({ at: 0, pct, resetsAt, building: 0 })
    expect(rising([r(14), r(16), r(15), r(17), r(15), r(3, 'w2'), r(2, 'w2')]).map(x => x.pct)).toEqual([14, 16, 16, 17, 17, 3, 3])
})

test('the most tickets seen building is the highest count with enough readings', async () => {
    const { mostSeen } = await import('./capacity.ts')
    const line = (at: number, t: string) => `{"ticket":"${t}","at":${at},"bytes":1,"cores":0}`
    const log = [...Array(40).keys()].flatMap(i => [line(i, 'T1'), line(i, 'T2')]).concat([line(99, 'T1'), line(99, 'T2'), line(99, 'T3')]).join('\n')
    expect(mostSeen(log)).toBe(2)
    expect(mostSeen('')).toBeNull()
})
