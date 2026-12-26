import { expect, test } from 'bun:test'
import { choose, busyCores, costOf, memoryFor, needsThread, parseLines, testRoom, usageRoom } from './capacity.ts'

test('one ticket costs its middle peak memory once enough are sampled', () => {
    const s = (ticket: string, bytes: number) => ({ ticket, at: 0, bytes, cores: 1 })
    expect(costOf([s('T1', 5)]).tickets).toBe(1)
    expect(costOf([s('T1', 5)]).bytes).toBeGreaterThan(1e9)
    expect(costOf([s('T1', 1), s('T1', 9), s('T2', 2), s('T3', 3), s('T4', 4), s('T5', 5)]).bytes).toBe(4)
})

test('a line cut off by a crash does not stop the samples being read', () => {
    expect(parseLines<{ ticket: string }>('{"ticket":"T1","at":0,"bytes":1,"cores":1}\n{"ticket":"T2","a').map(s => s.ticket)).toEqual(['T1'])
})

test('watch ends for a handed-out ticket once, as it passes 15 minutes', () => {
    const min = 60_000
    const r = { start: 0, handed: { T1: 0 }, idleQueue: [] }
    expect(needsThread(null, r, 14 * min, 0)).toEqual([])
    expect(needsThread(r, r, 16 * min, 0)).toEqual(['unclaimed: T1, handed out 16m ago'])
    // the watch started after that one already asked about it
    expect(needsThread(null, r, 18 * min, 17 * min)).toEqual([])
})

test('watch ends for a queued branch only when two reads in a row find nothing landing it', () => {
    const r = { start: 0, handed: {}, idleQueue: ['a'] }
    expect(needsThread(null, r, 0, 0)).toEqual([])
    expect(needsThread({ ...r, idleQueue: [] }, r, 0, 0)).toEqual([])
    expect(needsThread(r, r, 0, 0)).toEqual(['queue idle: a queued, nothing merging'])
})

test('busy cores are averaged from the oldest reading of the last 5 minutes', () => {
    const s = 1000
    const now = { at: 600 * s, busy: 500, all: 3000 }
    // 10 minutes old, 4 minutes old, 5 seconds old
    const readings = [{ at: 0, busy: 0, all: 0 }, { at: 360 * s, busy: 400, all: 2000 }, { at: 595 * s, busy: 400, all: 2990 }]
    expect(busyCores(readings, now, 15)).toBe(1.5)
    expect(busyCores([readings[2]], now, 15)).toBe(null)
    // counters from before a restart
    expect(busyCores([{ at: 360 * s, busy: 9000, all: 90000 }], now, 15)).toBe(null)
})

test('the test lock has room for the tickets its free time holds, and for none when it is always in use', () => {
    const min = 60_000
    const now = 100 * min
    const run = (from: number, to: number, waited: number) => ({ acquiredAt: from * min, releasedAt: to * min, waitedMs: waited * min })
    const two: [number, number][] = [[0, now], [0, now]]
    // 12 of the last 30 minutes for 2 tickets: 20% each, so 5 in all
    expect(testRoom([run(75, 87, 1)], two, 2, now)!.n).toBe(3)
    expect(testRoom([run(60, 85, 0), run(85, 100, 15)], two, 2, now)).toMatchObject({ busy: 1, waiting: 0.5, n: 0 })
    // a run before the window says nothing
    expect(testRoom([run(10, 20, 0)], two, 2, now)).toBe(null)
    expect(testRoom([], two, 2, now)).toBe(null)
    // two runs may share the lock: the same use fills half of it, and room doubles (10 in all, 8 more)
    expect(testRoom([run(75, 87, 1)], two, 2, now, 2)).toMatchObject({ busy: 0.2, n: 8 })
    // overlapping shared holds add up past the clock and still read as the share of both places
    expect(testRoom([run(70, 100, 0), run(70, 100, 0)], two, 2, now, 2)).toMatchObject({ busy: 1, n: 0 })
})

test('memory for several tickets is less than their peaks added up', () => {
    const GB = 1024 ** 3
    const at = (ticket: string, gb: number, n: number) => Array.from({ length: n }, (_, i) => ({ ticket, at: i, bytes: gb * GB, cores: 0 }))
    // each ticket uses 1 GB, and 5 GB a tenth of the time
    const samples = ['T1', 'T2'].flatMap(t => [...at(t, 1, 9), ...at(t, 5, 1)])
    const need = memoryFor(samples, 4).map(b => Math.round(b / GB))
    expect(need).toEqual([5, 6, 11, 12])
    // a ticket sampled more often weighs no more than the others
    expect(memoryFor([...samples, ...at('T2', 1, 9), ...at('T2', 5, 1)], 4).map(b => Math.round(b / GB))).toEqual(need)
    expect(memoryFor(at('T1', 2, 3), 3).map(b => Math.round(b / GB))).toEqual([2, 4, 6])
})

test('the week\'s usage holds tickets back only where the project paces itself by it', () => {
    const use = { pct: 10, hoursLeft: 40, tickets: 4, perHour: 1, perTicketHour: 0.5, budget: 2, resetsAt: '2026-01-01T00:00:00Z' } as unknown as Parameters<typeof usageRoom>[0]
    expect(usageRoom(use, 1, false)).toBeNull()
    expect(usageRoom(use, 1, true)?.n).toBe(3)
    expect(usageRoom(null, 0, true)).toBeNull()
})

test('a ticket built here waits for this machine, and the cloud ones behind it still start', () => {
    const here = (t: string) => t === 'T1' || t === 'T3'
    expect(choose(['T1', 'T2', 'T3', 'T4'], here, 9, 1)).toEqual(['T1', 'T2', 'T4'])
    expect(choose(['T1', 'T2'], here, 9, 0)).toEqual(['T2'])
    expect(choose(['T1', 'T2', 'T4'], here, 2, 1)).toEqual(['T1', 'T2'])
    // a project built here: every ticket is, so the smaller room holds
    expect(choose(['T1', 'T2', 'T4'], () => true, 9, 2)).toEqual(['T1', 'T2'])
    expect(choose(['T1'], () => true, 0, 2)).toEqual([])
})
