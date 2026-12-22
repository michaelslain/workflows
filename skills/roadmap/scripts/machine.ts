// machine: readings of the computer that need no project, shared by state.ts (the dashboards, capacity.ts)
// and agents.ts (how many agents a ticket may start).
import { spawnSync } from 'node:child_process'
import { totalmem } from 'node:os'

/** Bytes macOS can still hand out, caches it would drop included. */
export function freeMemory(): number {
    const r = spawnSync('memory_pressure', ['-Q'], { encoding: 'utf8' })
    const pct = r.stdout?.match(/free percentage: (\d+)%/)?.[1]
    if (!pct) throw new Error('cannot read free memory (memory_pressure -Q)')
    return (Number(pct) / 100) * totalmem()
}
