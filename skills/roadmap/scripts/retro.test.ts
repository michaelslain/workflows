import { expect, test } from 'bun:test'
import { workedIn } from './away.ts'
import { changedIn, cut, deepDue, fence, mediansOf, signalsOf, stagesIn, verdict } from './retro.ts'

test('a report changed something when its Changes section names a workflow file', () => {
    expect(changedIn('# r\n\n## Changes\n\n- **`skills/ticket/SKILL.md`**: shorter\n\n## Considered\n')).toBe(true)
    expect(changedIn('# r\n\n## Changes\n\nnone — no problems found\n\n## Considered\n- `skills/x`\n')).toBe(false)
})

test('the cut is the amount of work that best separates runs that changed something', () => {
    const runs = [1, 1, 1, 2, 2, 3].map(work => ({ work, changed: false })).concat([2, 6, 7, 9, 12].map(work => ({ work, changed: true })))
    expect(cut(runs)).toBe(6)
})

test('stage lines give minutes per stage, the last ending at the landing', () => {
    const run = 'eta: 1 x\nstage: 600 plan\nstage: 1200 build\nstage: 3000 review\n'
    expect(stagesIn(run, 3600_000).map(s => [s.stage, s.minutes])).toEqual([['plan', 10], ['build', 30], ['review', 10]])
    // a wait for the user inside the build is not build time
    expect(stagesIn(run, 3600_000, (a, b) => workedIn(a, b, [[1500_000, 2700_000]])).map(s => s.minutes)).toEqual([10, 10, 10])
})

test('signals: an interruption, an outlier, two trips back from review, a repeated fault, an open request', () => {
    const t = (ticket: string, worked: number, extra = {}) => ({ ticket, title: '', mode: 'default', worked, stages: [], repeats: 0, interrupts: 0, session: null, ...extra })
    const all = [10, 12, 14, 15, 16, 200].map(worked => ({ mode: 'default', worked }))
    const s = signalsOf({ landed: [t('T1', 200), t('T2', 12, { interrupts: 1 }), t('T3', 14, { repeats: 2 }), t('T4', 15)], all, failed: [], faults: [{ kind: 'gone' }, { kind: 'gone' }, { kind: 'once' }], requests: ['- x'] })
    expect(s.map(x => x.split(' ')[0])).toEqual(['T1', 'T2', 'T3', 'the', '1'])
    expect(signalsOf({ landed: [t('T4', 15)], all, failed: [], faults: [], requests: [] })).toEqual([])
    expect(fence([1, 2, 3])).toBeNull()
})

test('a change is moved when its number went the way it said, and reverted after two runs without', () => {
    const e = { run: 'r', change: 'c', files: ['skills/a'], metric: 'minutes-review', expect: 'down' as const, before: 10 }
    expect(verdict(e, 8, 0)).toBe('moved')
    expect(verdict(e, 10, 1)).toBe('wait')
    expect(verdict(e, undefined, 2)).toBe('revert')
})

test('a change that guards against a fault is never marked for reverting by a median', () => {
    const e = { run: 'r', change: 'c', files: ['skills/a'], metric: 'worked-default', expect: 'down' as const, before: 34, guard: 'a lost note' }
    expect([verdict(e, 96, 5), verdict(e, 10, 0)]).toEqual(['guard', 'guard'])
})

test('the wait from the finish report to main is a median of its own, over the tickets that have one', () => {
    const t = (landing: number | null) => ({ mode: 'default', worked: 60, stages: [], landing })
    expect(mediansOf([t(14), t(36), t(25), t(null)])).toEqual({ 'worked-default': 60, 'minutes-landing': 25 })
    expect(mediansOf([t(14), t(36), t(null)])).toEqual({ 'worked-default': 60 })
})

test('medians need three tickets, and the deep review is due after three runs without a lower median', () => {
    const t = (worked: number) => ({ mode: 'default', worked, stages: [{ stage: 'build', minutes: worked / 2, tokens: 1000 }] })
    expect(mediansOf([t(10), t(20)])).toEqual({})
    expect(mediansOf([t(10), t(20), t(30)])).toEqual({ 'worked-default': 20, 'minutes-build': 10, 'tokens-build': 1000 })
    const cloud = { mode: 'default', worked: 40, stages: [{ stage: 'build', minutes: 20, tokens: 0 }] }
    expect(mediansOf([t(10), t(20), t(30), cloud, cloud])['tokens-build']).toBe(1000)
    expect(deepDue([30, 30, 31, 31])).toBe(true)
    expect(deepDue([30, 30, 29, 30])).toBe(false)
    expect(deepDue([30, 31, 32])).toBe(false)
})
