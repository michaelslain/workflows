import { expect, test } from 'bun:test'
import { limited } from './audit.ts'
import { sleepWatch } from './watch.ts'

const MIN = 60_000
const fault = 'audit: stalled T7: idle 31m, not paused or waiting for the user // do: ask its session'

test('a fault is printed once per 30 minutes, whatever its numbers', () => {
    const seen = {}
    expect(limited([fault], seen, 100 * MIN)).toEqual([fault])
    expect(limited([fault.replace('31m', '40m')], seen, 110 * MIN)).toEqual([])
    expect(limited([fault.replace('31m', '61m')], seen, 131 * MIN)).toHaveLength(1)
})

test('printed three times in a row, a fault goes to the user once and is then silent', () => {
    const seen = {}
    for (const at of [0, 31, 62]) expect(limited([fault], seen, (100 + at) * MIN)).toEqual([fault])
    const fourth = limited([fault], seen, 200 * MIN)
    expect(fourth).toHaveLength(1)
    expect(fourth[0]).toStartWith('audit: repeated stalled T7')
    expect(fourth[0]).toContain('tell the user once')
    expect(limited([fault], seen, 300 * MIN)).toEqual([])
    expect(limited([fault], seen, 400 * MIN)).toEqual([])
})

test('a fault that went away for 30 minutes counts from one again', () => {
    const seen = {}
    for (const at of [0, 31, 62, 93]) limited([fault], seen, (100 + at) * MIN)
    expect(limited([], seen, 300 * MIN)).toEqual([])
    expect(limited([fault], seen, 301 * MIN)).toEqual([fault])
})

test('the older record of a printed fault, a bare time, still limits it', () => {
    const seen = { [fault.replace('31m', '#')]: 100 * MIN }
    expect(limited([fault], seen, 110 * MIN)).toEqual([])
})

test('a sleep is reported once the ticks have run on time for the settle span', () => {
    const slept = sleepWatch(0, MIN, 1.5 * MIN)
    expect(slept(5_000)).toBeNull()
    // the lid closes; a dark wake ticks once, then the real wake
    expect(slept(60 * MIN)).toBeNull()
    expect(slept(60 * MIN + 5_000)).toBeNull()
    expect(slept(120 * MIN)).toBeNull()
    expect(slept(121 * MIN)).toBeNull()
    expect(slept(121.6 * MIN)).toMatch(/^slept .* \(2h 0m\)$/)
    expect(slept(122 * MIN)).toBeNull()
})

test('a stray process growing older is one fault, said again only after the limit', () => {
    const seen = {}
    const stray = (m: number) => `audit: stray pid 27444: bun dev in website, whose ticket is not running, for ${m}m // do: the session that started it stops it`
    expect(limited([stray(6474)], seen, 100 * MIN)).toHaveLength(1)
    expect(limited([stray(6476)], seen, 102 * MIN)).toEqual([])
    expect(limited([stray(6490)], seen, 116 * MIN)).toEqual([])
    expect(limited([stray(6474).replace('27444', '37950')], seen, 116 * MIN)).toHaveLength(1)
})

test('memory pressure is reported from the system level and names the largest process', async () => {
    const { memoryPressure } = await import('./audit.ts')
    expect(memoryPressure(1, '')).toBeNull()
    const line = memoryPressure(2, ' 104857  11 /bin/small\n 13631488  4242 /opt/x/ollama\n')!
    expect(line).toContain('memory pressure high')
    expect(line).toContain('ollama (pid 4242, 13.0 GB)')
})

test('memory pressure with another process on top is the same fault', async () => {
    const { limited } = await import('./audit.ts')
    const seen = {}
    expect(limited(['audit: memory pressure high, swap 9.0 GB used; the largest process is node (pid 1, 1.9 GB) // do: x'], seen, 1e9).length).toBe(1)
    expect(limited(['audit: memory pressure high, swap 7.1 GB used; the largest process is bun (pid 2, 2.4 GB), and all Chrome processes hold 5.9 GB // do: x'], seen, 1e9 + 60_000).length).toBe(0)
})

test('a nearly empty battery is reported, with the cable when the charger gives less than its name', async () => {
    const { lowBattery } = await import('./audit.ts')
    const at = (pct: number, from = 'AC Power') => `Now drawing from '${from}'\n -InternalBattery-0 (id=1)\t${pct}%; charging; 20:00 remaining present: true\n`
    expect([lowBattery(at(11)), lowBattery('')]).toEqual([null, null])
    expect(lowBattery(at(7), '"AdapterDetails" = {"Watts"=60,"Name"="96W USB-C Power Adapter"}')).toContain('its 96 W charger giving 60 W')
    expect(lowBattery(at(7), '"AdapterDetails" = {"Watts"=96,"Name"="96W USB-C Power Adapter"}')).not.toContain('charger')
    expect(lowBattery(at(7, 'Battery Power'))).toContain('plug it in')
})
