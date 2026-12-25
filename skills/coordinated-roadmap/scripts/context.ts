#!/usr/bin/env bun
// context: how full this session's context is, read from its own transcript, and whether to hand the
// roadmap thread over to a fresh one.
//
// usage: bun context.ts [--session-id ID]   (default $CLAUDE_CODE_SESSION_ID)
//   context:  185k of ~246k before compaction (75%), 0 compactions; a busy stretch needs ~27k
//   handover: no
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

// the automatic compaction point: the size each earlier compaction in this transcript fired at
// (a drop of over 50k between turns), else the size it last fired at in the newest other transcripts of
// this project on the same model (the point moves with the app: 246k on 2026-12-18, 366k on 2026-12-23),
// else 366k
const FALLBACK_CEILING = 366_000
const NEIGHBOURS = 40
// room a busy stretch needs: the most this transcript grew over any 20 turns after its start, else
// FALLBACK_STRETCH, the median of that figure over 16 roadmap threads on 2026-12-24 (38k to 103k). The
// start ends when the watcher first runs: reading the skills and the old threads adds 38k to 105k once,
// and counted as a busy stretch it handed a thread over 16 minutes in.
const STRETCH_TURNS = 20
const FALLBACK_STRETCH = 54_000
const STARTED = 'watch.ts --coordinated'

const i = process.argv.indexOf('--session-id')
const id = i >= 0 ? process.argv[i + 1] : process.env.CLAUDE_CODE_SESSION_ID
if (!id) {
    console.error('context: no session id (pass --session-id or set CLAUDE_CODE_SESSION_ID)')
    process.exit(1)
}
const root = join(homedir(), '.claude/projects')
const file = readdirSync(root)
    .map(d => join(root, d, `${id}.jsonl`))
    .filter(existsSync)
    .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0]
if (!file) {
    console.error(`context: no transcript for ${id}`)
    process.exit(1)
}

function read(path: string) {
    let used = 0
    let compactions = 0
    let model = ''
    const sizes: number[] = []
    const peaks: number[] = []
    let started = 0
    let last = ''
    for (const line of readFileSync(path, 'utf8').split('\n')) {
        if (!line) continue
        if (line.includes('"isCompactSummary":true')) compactions++
        if (!line.includes('"usage"')) continue
        try {
            const m = JSON.parse(line).message
            const u = m?.usage
            // an app notice is written as a turn with no usage; it is not a drop to zero
            if (!u || m.model === '<synthetic>') continue
            const n = (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0)
            if (used - n > 50_000) peaks.push(used)
            used = n
            // a turn is written once per content block, each with the same id and usage
            if (m.id && m.id === last) sizes[sizes.length - 1] = n
            else sizes.push(n)
            last = m.id ?? ''
            if (m.model) model = m.model
            if (!started && Array.isArray(m.content) && m.content.some((b: any) => b.type === 'tool_use' && String(b.input?.command ?? '').includes(STARTED)))
                started = sizes.length
        } catch {}
    }
    return { used, compactions, model, sizes, peaks, started }
}
const median = (a: number[]) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)]
const { used, compactions, model, sizes, peaks, started } = read(file)
/** Where compaction last fired in each of the newest other transcripts beside this one, same model. */
function neighbours(): number[] {
    const dir = join(file, '..')
    const out: number[] = []
    const others = readdirSync(dir)
        .filter(f => f.endsWith('.jsonl') && join(dir, f) !== file)
        .map(f => ({ f: join(dir, f), at: statSync(join(dir, f)).mtimeMs }))
        .sort((a, b) => b.at - a.at)
        .slice(0, NEIGHBOURS)
    for (const o of others) {
        if (out.length >= 5) break
        const r = read(o.f)
        if (r.model === model && r.peaks.length) out.push(r.peaks.at(-1)!)
    }
    return out
}
const near = peaks.length ? [] : neighbours()
const ceiling = peaks.length ? median(peaks) : near.length ? median(near) : FALLBACK_CEILING
let stretch = 0
for (let k = started; k + STRETCH_TURNS < sizes.length; k++) {
    const grew = Math.max(...sizes.slice(k, k + STRETCH_TURNS + 1)) - sizes[k]
    // a compaction inside the window is a drop, not growth
    if (grew > stretch && !sizes.slice(k, k + STRETCH_TURNS + 1).some((v, j, a) => j > 0 && a[j - 1] - v > 50_000)) stretch = grew
}
if (!stretch) stretch = FALLBACK_STRETCH
const share = used / ceiling
console.log(
    `context:  ${Math.round(used / 1000)}k of ~${Math.round(ceiling / 1000)}k before compaction (${Math.round(share * 100)}%), ${compactions} compaction${compactions === 1 ? '' : 's'}; a busy stretch needs ~${Math.round(stretch / 1000)}k`,
)
console.log(`handover: ${ceiling - used < stretch || compactions > 0 ? 'yes' : 'no'}`)
