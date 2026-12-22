#!/usr/bin/env bun
// agents: how many builder agents a ticket may start right now, from what the machine has free.
// Every ticket on the machine asks the same question, so the load each one sees already holds the others.
//
//   bun agents.ts [--want <N>] [--cores-each <n>] [--gib-each <n>]
//
// prints `agents: <N>` and the reading it came from. N is at least 1 (the session can always build one
// step itself) and at most --want (the plan's parallel steps). An agent thinks on the API, so what it
// costs here is its tools: a typecheck or a focused test, about one core and one GiB while it runs.
// Those two are starting values nobody has measured; pass the measured ones once the retro has them.
import { cpus, loadavg } from 'node:os'
import { freeMemory } from './machine.ts'

const args = process.argv.slice(2)
const num = (k: string, d: number) => {
    const i = args.indexOf(`--${k}`)
    const v = i >= 0 ? Number(args[i + 1]) : NaN
    return v > 0 ? v : d
}

const want = num('want', Infinity)
const cores = cpus().length
const freeCores = Math.max(0, cores - loadavg()[0])
const freeGib = freeMemory() / 1024 ** 3
const byCpu = Math.floor(freeCores / num('cores-each', 1))
const byMem = Math.floor(freeGib / num('gib-each', 1))
const n = Math.max(1, Math.min(want, byCpu, byMem))
const limit = n === want ? 'the plan' : byCpu <= byMem ? 'cores' : 'memory'
console.log(`agents: ${n}`)
console.log(`  cores free ${freeCores.toFixed(1)} of ${cores}, memory free ${freeGib.toFixed(1)} GiB; limited by ${n === 1 && Math.min(byCpu, byMem) < 1 ? 'a busy machine' : limit}`)
