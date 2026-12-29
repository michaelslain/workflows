import { expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { cpus, tmpdir } from 'node:os'
import { join } from 'node:path'
import { holdLanding, holds, room, type Hold } from './heavy.ts'

const KEPT = cpus().length * 0.25

const hold = (cores: number, gib: number, at: number): Hold => ({ pid: 1, cores, gib, what: 'x', at })

test('the first heavy step is always admitted, the next only into free room', () => {
    const busy = { freeCores: 0, freeGib: 0.2, pressure: 1 }
    expect(room({ cores: 8, gib: 12 }, [], busy, 0).ok).toBe(true)
    expect(room({ cores: 2, gib: 8 }, [], { freeCores: 7, freeGib: 7.2, pressure: 2 }, 0).ok).toBe(false)
    const r = { freeCores: 6 + KEPT, freeGib: 10, pressure: 1 }
    expect(room({ cores: 4, gib: 2 }, [hold(4, 2, 0)], r, 10 * 60_000).ok).toBe(true)
    expect(room({ cores: 8, gib: 2 }, [hold(4, 2, 0)], r, 10 * 60_000).ok).toBe(false)
    expect(room({ cores: 2, gib: 12 }, [hold(4, 2, 0)], r, 10 * 60_000).ok).toBe(false)
})

test('a step admitted a moment ago is counted before it shows in the readings', () => {
    const r = { freeCores: 6 + KEPT, freeGib: 10, pressure: 1 }
    expect(room({ cores: 4, gib: 2 }, [hold(4, 2, 0)], r, 5_000).ok).toBe(false)
})

test('under memory pressure heavy steps run one at a time', () => {
    expect(room({ cores: 1, gib: 1 }, [hold(1, 1, 0)], { freeCores: 10, freeGib: 10, pressure: 2 }, 10 * 60_000).ok).toBe(false)
})

test('a step marked alone shares the machine with no other heavy step', () => {
    const r = { freeCores: 100, freeGib: 100, pressure: 1 }
    expect(room({ cores: 1, gib: 1 }, [{ ...hold(2, 8, 0), alone: true }], r, 10 * 60_000).ok).toBe(false)
    expect(room({ cores: 2, gib: 8, alone: true }, [hold(1, 1, 0)], r, 10 * 60_000).ok).toBe(false)
    expect(room({ cores: 2, gib: 8, alone: true }, [], r, 0).ok).toBe(true)
})

test("a step that asks while a landing's gate runs waits for that one, and not for a later one", () => {
    const free = { freeCores: 100, freeGib: 100, pressure: 1 }
    const gate = { ...hold(7, 7, 60_000), landing: true }
    expect(room({ cores: 1, gib: 1 }, [gate], free, 90_000, 80_000).ok).toBe(false)
    expect(room({ cores: 1, gib: 1 }, [gate], free, 90_000, 50_000).ok).toBe(true)
})

test('a landing takes its room at once and gives it back', () => {
    const dir = mkdtempSync(join(tmpdir(), 'heavy-'))
    const giveBack = holdLanding('the landing gate of x', dir)
    expect(holds(dir)).toMatchObject([{ pid: process.pid, landing: true }])
    giveBack()
    expect(holds(dir)).toEqual([])
    rmSync(dir, { recursive: true })
})

test('while a person uses the machine a heavy step waits for the others and for the test run going when it asked', () => {
    const r = { freeCores: 100, freeGib: 100, pressure: 1, person: true }
    expect(room({ cores: 1, gib: 1 }, [], r, 90_000).ok).toBe(true)
    expect(room({ cores: 1, gib: 1 }, [hold(1, 1, 0)], r, 10 * 60_000).ok).toBe(false)
    expect(room({ cores: 1, gib: 1 }, [], { ...r, testsSince: 50_000 }, 90_000, 60_000).ok).toBe(false)
    expect(room({ cores: 1, gib: 1 }, [], { ...r, testsSince: 70_000 }, 90_000, 60_000).ok).toBe(true)
    expect(room({ cores: 1, gib: 1 }, [], { ...r, person: false, testsSince: 50_000 }, 90_000, 60_000).ok).toBe(true)
})

test('a person is there while keys or pointer moved in the last 10 minutes, or on battery', async () => {
    const { personFrom } = await import('./machine.ts')
    const idle = (min: number) => `"HIDIdleTime" = ${min * 60_000 * 1e6}`
    expect([personFrom("'AC Power'", idle(1)), personFrom("'AC Power'", idle(11)), personFrom("'Battery Power'", idle(11)), personFrom('', '')]).toEqual([true, false, true, false])
})
