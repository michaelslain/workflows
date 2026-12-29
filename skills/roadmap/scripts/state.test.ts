import { expect, test } from 'bun:test'
import { earlier, expectedMs, onAnswer } from './state.ts'

test("a session's long guess is held to what landed tickets took, and kept when none ran this long", () => {
    const typ = { ms: 120, n: 3, all: [60, 120, 180] }
    expect(earlier(300, expectedMs(typ, 90))).toBe(120)
    expect(earlier(100, expectedMs(typ, 90))).toBe(100)
    expect(earlier(300, expectedMs(typ, 200))).toBe(300)
})

test('a queued message starts a turn, so idle time before it is not work', async () => {
    const { turnsIn } = await import('./state.ts')
    const at = (s: number) => new Date(1_700_000_000_000 + s * 1000).toISOString()
    const spans = turnsIn([
        `{"type":"user","timestamp":"${at(0)}","message":{"content":"go"}}`,
        `{"type":"assistant","timestamp":"${at(60)}"}`,
        `{"type":"queue-operation","timestamp":"${at(900)}"}`,
        `{"type":"user","timestamp":"${at(900)}","message":{"content":"next"}}`,
        `{"type":"assistant","timestamp":"${at(930)}"}`,
    ])
    expect(spans.reduce((s, [a, b]) => s + b - a, 0)).toBe(90_000)
})

test('a session that closed after reading an answer waits for the user again', () => {
    const t = { ticket: 'T1', title: 'x', session: 'T1 x [aaaaaaaa-1]' } as Parameters<typeof onAnswer>[0]
    expect(onAnswer(t, [{ sessionId: 'aaaaaaaa-1' }], () => true)).toBe(true)
    expect(onAnswer(t, [{ sessionId: 'bbbbbbbb-2' }], () => true)).toBe(false)
    expect(onAnswer(t, [{ sessionId: 'aaaaaaaa-1' }], () => false)).toBe(false)
})

test('time away counts against a cloud ticket only from when it was built', async () => {
    const { idleSpans, spansAfter } = await import('./state.ts')
    expect(spansAfter([[0, 10], [20, 40], [50, 60]], 30)).toEqual([[30, 40], [50, 60]])
    expect(idleSpans(undefined, Date.now(), 'cloud [cmsg_a1]')).toEqual([])
})
