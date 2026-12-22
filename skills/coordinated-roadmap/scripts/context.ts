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
// (a drop of over 50k between turns), else 246k, what it fired at in the roadmap and workflow threads
// on 2026-12-18
const FALLBACK_CEILING = 246_000
// room a busy stretch needs: the most this transcript grew over any 20 turns, else 34k, the median of
// that figure over five roadmap threads on 2026-12-19 (27k to 51k). A thread starts at about 127k of a
// ~246k ceiling, so a fixed share of the ceiling handed over after 40 minutes of work.
const STRETCH_TURNS = 20
const FALLBACK_STRETCH = 34_000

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

let used = 0
let compactions = 0
const sizes: number[] = []
const peaks: number[] = []
for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (!line) continue
    if (line.includes('"isCompactSummary":true')) compactions++
    if (!line.includes('"usage"')) continue
    try {
        const u = JSON.parse(line).message?.usage
        if (!u) continue
        const n = (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0)
        if (used - n > 50_000) peaks.push(used)
        used = n
        sizes.push(n)
    } catch {}
}
const ceiling = peaks.length ? peaks.sort((a, b) => a - b)[Math.floor(peaks.length / 2)] : FALLBACK_CEILING
let stretch = 0
for (let k = 0; k + STRETCH_TURNS < sizes.length; k++) {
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
