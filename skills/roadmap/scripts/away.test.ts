import { expect, test } from 'bun:test'
import { awakeMs, awayIn, merge, quietOf, sleepsOf, workedIn } from './away.ts'

const at = (hm: string) => Date.parse(`2026-12-14T${hm}:00-08:00`)

test('a lid-closed sleep runs to the full wake, through its dark wakes and the log lines about them', () => {
    const log = [
        "2026-12-14 00:21:00 -0800 Sleep               \tEntering Sleep state due to 'Clamshell Sleep'",
        '2026-12-14 00:21:30 -0800 Wake Requests       \t[*process=dasd request=SleepService]',
        '2026-12-14 00:22:00 -0800 DarkWake            \tDarkWake from Deep Idle [CDNP]',
        "2026-12-14 00:23:00 -0800 Sleep               \tEntering Sleep state due to 'Maintenance Sleep'",
        '2026-12-14 00:46:00 -0800 Wake                \tWake from Deep Idle [CDNVA]',
    ].join('\n')
    expect(sleepsOf(log)).toEqual([[at('00:21'), at('00:46')]])
})

test('a silence counts as away only past five minutes, the one still going included', () => {
    const m = (hm: string) => at(hm) / 60_000
    expect(quietOf([m('01:00'), m('01:05'), m('01:30')], at('01:40'))).toEqual([
        [at('01:06'), at('01:30')],
        [at('01:31'), at('01:40')],
    ])
})

test('overlapping away times count once, and only inside the asked span', () => {
    const spans = merge([[at('02:10'), at('02:30')], [at('02:00'), at('02:20')]])
    expect(awayIn(at('02:05'), at('03:00'), spans)).toBe(25 * 60_000)
    expect(workedIn(at('02:05'), at('03:00'), spans)).toBe(30 * 60_000)
})

test('awake time is zero while asleep and counts from the last full wake', () => {
    const k = (sec: number) => `{ sec = ${sec}, usec = 5 } Tue Dec 22 20:54:15 2026`
    const now = 2_000_000_000_000
    // slept, then woke ten minutes ago
    expect(awakeMs(now, `${k(now / 1000 - 1200)}\n${k(now / 1000 - 600)}\n`)).toBe(600_000)
    // a lid-closed wake: the last sleep is later than the last full wake
    expect(awakeMs(now, `${k(now / 1000 - 30)}\n${k(now / 1000 - 600)}\n`)).toBe(0)
    // no such kernel values
    expect(awakeMs(now, '')).toBe(Infinity)
})
