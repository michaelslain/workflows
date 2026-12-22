import { expect, test } from 'bun:test'
import { slowOf } from './slow.ts'

const MIN = 60_000
const all = [10, 20, 30, 40].map(m => m * MIN)
const keys = (spent: number, left: number | null) => slowOf(spent * MIN, left === null ? null : left * MIN, all, 0).map(s => s.key)

test('a ticket inside the time three in four took is not named', () => {
    expect(keys(10, 20)).toEqual([])
    expect(keys(39, null)).toEqual([])
})
test('a long ticket that keeps to its estimate is named once, and again only when its whole time grows', () => {
    expect([keys(3, 97), keys(26, 74), keys(48, 52)]).toEqual([['long 2'], ['long 2'], ['long 2']])
    expect(keys(48, 80)).toEqual(['long 3'])
    expect(keys(125, null)).toEqual(['long 3'])
})
test('a missed estimate is named on its own', () => {
    expect(keys(10, -3)).toEqual(['late -180'])
})
