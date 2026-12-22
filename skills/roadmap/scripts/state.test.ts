import { expect, test } from 'bun:test'
import { earlier, expectedMs } from './state.ts'

test("a session's long guess is held to what landed tickets took, and kept when none ran this long", () => {
    const typ = { ms: 120, n: 3, all: [60, 120, 180] }
    expect(earlier(300, expectedMs(typ, 90))).toBe(120)
    expect(earlier(100, expectedMs(typ, 90))).toBe(100)
    expect(earlier(300, expectedMs(typ, 200))).toBe(300)
})
