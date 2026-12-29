// machine: readings of the computer that need no project, shared by state.ts (the dashboards, capacity.ts)
// and agents.ts (how many agents a ticket may start).
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { platform, totalmem } from 'node:os'

/** No key or pointer for this long and nobody is there: macOS turns the screen off after the same 10 minutes. */
const AWAY_MS = 10 * 60_000
/** Is a person using this machine, or is it on its battery? From what `pmset -g batt` and `ioreg` print; false where neither answers. */
export function personFrom(power: string, input: string): boolean {
    if (power.includes("'Battery Power'")) return true
    const idle = input.match(/"HIDIdleTime"\s*=\s*(\d+)/)?.[1]
    return idle !== undefined && Number(idle) / 1e6 < AWAY_MS
}
export function personHere(): boolean {
    if (platform() !== 'darwin') return false
    const out = (cmd: string, args: string[]) => spawnSync(cmd, args, { encoding: 'utf8' }).stdout ?? ''
    return personFrom(out('pmset', ['-g', 'batt']), out('ioreg', ['-rd1', '-c', 'IOHIDSystem']))
}

/** Bytes the system can still hand out, caches it would drop included. */
export function freeMemory(): number {
    // a cloud session's container
    if (platform() === 'linux') {
        const kb = readFileSync('/proc/meminfo', 'utf8').match(/^MemAvailable:\s+(\d+) kB/m)?.[1]
        if (!kb) throw new Error('cannot read free memory (/proc/meminfo)')
        return Number(kb) * 1024
    }
    const r = spawnSync('memory_pressure', ['-Q'], { encoding: 'utf8' })
    const pct = r.stdout?.match(/free percentage: (\d+)%/)?.[1]
    if (!pct) throw new Error('cannot read free memory (memory_pressure -Q)')
    return (Number(pct) / 100) * totalmem()
}
