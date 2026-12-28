import { expect, test } from 'bun:test'
import { dueAt, expected, isRunning, next, parse, report, type State } from './routines.ts'

const file = (days = 7, extra = '') => `---\nevery: ${days} days\nmodel: sonnet\neffort: medium\nminutes: 30\n${extra}---\n\nLook around.\n`
const now = Date.parse('2026-03-10T12:00:00Z')
const ago = (h: number) => new Date(now - h * 3_600_000).toISOString()

test('the top of a file says when and on what', () => {
    expect(parse('a', file(14, 'roadmap: one item\n'))).toEqual({ name: 'a', days: 14, model: 'sonnet', effort: 'medium', minutes: 30, together: true, agents: false, does: 'Look around.', prompt: 'Look around.' })
    expect(() => parse('a', 'Look around.')).toThrow('every:')
    expect(() => parse('a', file().replace('7 days', 'weekly'))).toThrow('every:')
})

test('what it does: its own line, or the first sentence of its prompt', () => {
    expect(parse('a', file(7, 'does: looks for holes\n')).does).toBe('looks for holes')
    expect(parse('a', file().replace('Look around.', 'Look\naround, v1.2 too. Then more.')).does).toBe('Look around, v1.2 too.')
})

test('one a day, the longest overdue first, and nothing before its days are over', () => {
    const all = ['a', 'b', 'c'].map(n => parse(n, file()))
    expect(next([], {}, now).why).toContain('no routines')
    expect(next(all, {}, now).run?.name).toBe('a')
    const state: State = { a: { started: ago(24), ok: true }, b: { started: ago(200), ok: true }, c: { started: ago(300), ok: true } }
    expect(next(all, state, now).run?.name).toBe('c')
    expect(next(all, { ...state, c: { started: ago(3), ok: true } }, now)).toEqual({ why: 'one ran in the last 20 hours: one a day' })
    expect(next(all, { a: { started: ago(24), ok: true }, b: { started: ago(48), ok: true }, c: { started: ago(72), ok: true } }, now).why).toBe('none is due')
})

test('the days ahead: one a day, never before it is due', () => {
    const all = ['a', 'b', 'c'].map(n => parse(n, file()))
    const at = expected(all, { a: { started: ago(4), ok: true } }, now)
    const h = (t: number) => (t - now) / 3_600_000
    expect([h(at.b), h(at.c), h(at.a)]).toEqual([16, 36, 160])
    expect(expected([], {}, now)).toEqual({})
})

test('a run counts as going only while its process lives', () => {
    expect(isRunning({ started: ago(0), ok: false, pid: process.pid })).toBe(true)
    expect(isRunning({ started: ago(0), ok: true, pid: process.pid })).toBe(false)
    expect(isRunning({ started: ago(0), ok: false })).toBe(false)
})

test('a failed run comes back the next day, not a week later', () => {
    const r = parse('a', file())
    expect(dueAt(r, { started: ago(21), ok: false })).toBeLessThanOrEqual(now)
    expect(dueAt(r, { started: ago(21), ok: true })).toBeGreaterThan(now)
})

test('a report says when it found nothing', () => {
    const r = parse('a', file())
    expect(report(r, '2026-03-10', { summary: 'ok', findings: [], not_checked: '' })).toContain('## Findings\n\nnone')
    expect(report(r, '2026-03-10', { summary: 'ok', findings: [{ title: 'x\ny', detail: 'd', evidence: 'e', done_when: 'z' }], not_checked: 'n' })).toContain('### x y')
})
