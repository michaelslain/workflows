import { expect, test } from 'bun:test'
import { merge, workedIn } from './away.ts'
import { landedPerHour, linksIn, userSpokeIn, waitsIn } from './state.ts'

test('time a ticket waited for the user is not time worked, an open wait included', () => {
    const run = 'waits-for-user: 9000 look\nwaited: 2000 5000\neta: 1 x y\nwaited: 6000 7000\n'
    const waits = waitsIn(run, 10_000_000)
    expect(waits).toEqual([[2_000_000, 5_000_000], [6_000_000, 7_000_000], [9_000_000, 10_000_000]])
    // away from 4000 to 6500 overlaps both waits: nothing is subtracted twice
    expect(workedIn(0, 10_000_000, merge([...waits, [4_000_000, 6_500_000]]))).toBe(4_000_000)
    expect(waitsIn('eta: 5 x', 10)).toEqual([])
})

test('a waiting ticket lists the links to open, labelled by their words or the story name', () => {
    const run = 'waits-for-user: 9 look\ntry-link: http://localhost:1/?path=/story/a-b--side-list\ntry-link: https://x.io/y the doc text\ntry-link: javascript:x no\n'
    expect(linksIn(run)).toEqual([
        { url: 'http://localhost:1/?path=/story/a-b--side-list', label: 'side list' },
        { url: 'https://x.io/y', label: 'the doc text' },
    ])
    expect(linksIn('eta: 5 x')).toEqual([])
})

test('a message of the user counts from when the session read it, a coordinator note or a tool result does not', () => {
    const cite = (who: string) => `<cited id=\\"cmsg_1\\" author=\\"${who}\\" name=\\"M\\">`
    const line = (type: string, at: string, text: string) => `{"type":"${type}","timestamp":"2026-12-14T23:0${at}.000Z","x":"${text}"}`
    const at = (m: string) => Date.parse(`2026-12-14T23:0${m}.000Z`)
    const queued = `{"attachment":{"type":"queued_command","prompt":"${cite('user')}"},"type":"attachment","timestamp":"2026-12-14T23:03:17.000Z"}`
    expect(userSpokeIn([line('user', '5:16', cite('user'))])).toBe(at('5:16'))
    expect(userSpokeIn([line('assistant', '5:41', 'x'), queued])).toBe(at('5:41'))
    expect(userSpokeIn([line('user', '5:16', cite('coordinator'))])).toBe(0)
    expect(userSpokeIn([line('user', '5:16', `"type":"tool_result" ${cite('user')}`)])).toBe(0)
})

test('landed an hour counts the last day and only the hours the computer was on', () => {
    const now = Date.parse('2026-12-14T12:00:00Z')
    const landed = ['2026-12-14T11:00:00Z', '2026-12-13T13:00:00Z', '2026-12-13T11:00:00Z'].map(landedAt => ({ ticket: 'T1', title: '', status: '', landedAt }))
    expect(landedPerHour(landed, now, [])).toBe(0.1)
    expect(landedPerHour(landed, now, [[now - 14 * 3_600_000, now - 10 * 3_600_000]])).toBe(0.1)
    expect(landedPerHour(landed, now, [[now - 24 * 3_600_000, now - 4 * 3_600_000]])).toBe(0.5)
    expect(landedPerHour(landed, now, [[0, now - 60_000]])).toBe(null)
})

test('time a ticket was paused is not time worked', () => {
    expect(waitsIn('paused: 100 T1 lands\nwaited: 10 20\n', 200_000)).toEqual([[10_000, 20_000], [100_000, 200_000]])
})
