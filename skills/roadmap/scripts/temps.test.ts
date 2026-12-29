import { expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { tidy } from './temps.ts'

test('only an empty, week-old folder of the project\'s tests that nothing uses goes', () => {
    const dir = mkdtempSync(join(tmpdir(), 'temps-'))
    const old = Date.now() / 1000 - 8 * 86_400
    const make = (name: string, days = 8) => {
        mkdirSync(join(dir, name))
        return () => utimesSync(join(dir, name), old + (8 - days) * 86_400, old + (8 - days) * 86_400)
    }
    const age = ['t-empty', 't-full', 't-used', 'other-empty'].map(n => make(n))
    const young = make('t-young', 6)
    writeFileSync(join(dir, 't-full/note'), 'x')
    symlinkSync(join(dir, 'other-empty'), join(dir, 't-link'))
    for (const f of [...age, young]) f()
    expect(tidy(dir, [], {})).toBe(0)
    expect(tidy(dir, ['t-'], { used: new Set(['t-used']) })).toBe(1)
    expect(['t-empty', 't-full/note', 't-used', 'other-empty', 't-young', 't-link'].map(n => existsSync(join(dir, n)))).toEqual([false, true, true, true, true, true])
})
