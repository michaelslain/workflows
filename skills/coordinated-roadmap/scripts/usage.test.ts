import { expect, test } from 'bun:test'
import { efficiency, efficiencyNow, type Reading } from './usage.ts'

const DAY = 24 * 3_600_000
const r = (day: number, pct: number, resetsAt = 'w1'): Reading => ({ at: day * DAY, pct, resetsAt, building: 0 })

test('tickets per 1% of usage counts the points used on both sides of a reset', () => {
    const readings = [r(0, 40), r(2, 60), r(3, 5, 'w2'), r(4, 15, 'w2')]
    // 20 points before the reset and 15 after it
    expect(efficiency([1, 2, 3.5, 9].map(d => d * DAY), readings, 0, 5 * DAY)).toEqual({ perPoint: 0.09, landed: 3, points: 35 })
})

test('no figure where the readings do not reach back, or under ten points', () => {
    expect(efficiency([DAY], [r(1, 0), r(2, 50)], 0, 3 * DAY)).toBeNull()
    expect(efficiency([DAY], [r(0, 0), r(2, 9)], 0, 3 * DAY)).toBeNull()
    expect(efficiency([], [], 0, DAY)).toBeNull()
})

test('the last seven days stand beside the seven before them', () => {
    const readings = [r(0, 0), r(7, 20), r(14, 60)]
    const landed = [1, 2, 8, 9, 10, 11, 12, 13].map(d => d * DAY)
    expect(efficiencyNow(landed, readings, 14 * DAY)).toEqual({ perPoint: 0.15, landed: 6, points: 40, before: 0.1 })
    expect(efficiencyNow(landed, readings.slice(1), 14 * DAY)?.before).toBeNull()
})
