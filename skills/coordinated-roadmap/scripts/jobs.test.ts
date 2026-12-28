import { expect, test } from 'bun:test'
import { inOrder, noon, often, reviewsIn, type Job } from './jobs.ts'

test('the daily reviews are the bullets of their section, and none is none', () => {
    expect(reviewsIn('# x\n\n## Daily reviews\n\n- Review saved errors (below).\n- Review the retro.\n\n## Review saved errors\n\n- not this\n')).toEqual(['saved errors', 'the retro'])
    expect(reviewsIn('## Daily reviews\n\nnone\n\n## Only here\n\n- not this\n')).toEqual([])
    expect(reviewsIn('nothing')).toEqual([])
})

test('running first, then the soonest, off last', () => {
    const job = (title: string, over: Partial<Job>): Job => ({ title, does: '', every: '', on: true, state: 'ok', last: 1, next: 5, ...over })
    expect(inOrder([job('off', { on: false, next: null }), job('later', { next: 9 }), job('soon', { next: 2 }), job('going', { state: 'running', next: 20 })]).map(j => j.title)).toEqual(['going', 'soon', 'later', 'off'])
})

test('words and days', () => {
    expect([1, 7, 14, 3].map(often)).toEqual(['daily', 'weekly', 'every 2 weeks', 'every 3 days'])
    expect(new Date(noon(Date.now())).getHours()).toBe(12)
})
