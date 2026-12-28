import { expect, test } from 'bun:test'
import { mkdtempSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildOf, onScreen } from './hidden.ts'

test('any part of a window on any screen counts', () => {
    const screens = [{ x: 0, y: 0, w: 1800, h: 1169 }, { x: -1920, y: 0, w: 1920, h: 1080 }]
    const at = (x: number, y: number) => onScreen({ x, y, w: 1000, h: 700 }, screens)
    expect([at(100, 100), at(-2880, 200), at(-6000, 200), at(1800, 0), at(0, 1169)]).toEqual([true, true, false, false, false])
    expect(onScreen({ x: 0, y: 0, w: 0, h: 0 }, screens)).toBe(false)
})

test('a rebuilt binary is another build', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'hidden-')), 'app')
    writeFileSync(file, 'one')
    const was = buildOf(['nice', '-n', '19', file, '--flag'])
    expect(was).toBe(buildOf([file]))
    utimesSync(file, 1, 1)
    expect(buildOf([file])).not.toBe(was)
    expect(buildOf(['app'])).toBeNull()
})
