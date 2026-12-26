// machine: readings of the computer that need no project, shared by state.ts (the dashboards, capacity.ts)
// and agents.ts (how many agents a ticket may start).
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { platform, totalmem } from 'node:os'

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
