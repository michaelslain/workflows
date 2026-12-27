import { expect, test } from 'bun:test'
import { dueAt, next, parse, report, type State } from './routines.ts'

const file = (days = 7, extra = '') => `---\nevery: ${days} days\nmodel: sonnet\neffort: medium\nminutes: 30\n${extra}---\n\nLook around.\n`
const now = Date.parse('2026-03-10T12:00:00Z')
const ago = (h: number) => new Date(now - h * 3_600_000).toISOString()

test('the top of a file says when and on what', () => {
    expect(parse('a', file(14, 'roadmap: one item\n'))).toEqual({ name: 'a', days: 14, model: 'sonnet', effort: 'medium', minutes: 30, together: true, agents: false, prompt: 'Look around.' })
    expect(() => parse('a', 'Look around.')).toThrow('every:')
    expect(() => parse('a', file().replace('7 days', 'weekly'))).toThrow('every:')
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
