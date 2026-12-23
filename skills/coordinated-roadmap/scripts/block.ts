#!/usr/bin/env bun
// block: the coordinator's block from reference/coordinator.md, stamped. The coordinator works in the
// cloud and cannot read this machine's files, so the block is all it knows of the workflow; the stamp
// is how the roadmap thread tells whether the one in the project's instructions is the current one.
//
//   block.ts          the block, `<stamp>` filled in, every other `<…>` left for the roadmap thread
//   block.ts stamp    the stamp alone: eight hex characters of the block's text
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const FILE = join(import.meta.dir, '..', 'reference', 'coordinator.md')

/** The fenced block of the reference file, as written. */
export function template(file = FILE): string {
    // the block is the file's ```text fence; the standing instructions above it are a plain fence
    const m = readFileSync(file, 'utf8').match(/```text\n([\s\S]*?)\n```/)
    if (!m) throw new Error(`${file}: no \`\`\`text block`)
    return m[1]
}
export const stampOf = (text: string): string => createHash('sha256').update(text).digest('hex').slice(0, 8)
export const stamped = (text: string): string => text.replaceAll('<stamp>', stampOf(text))

if (import.meta.main) {
    const t = template()
    if (!t.includes('<stamp>')) {
        console.error('block: the block has no <stamp> line')
        process.exit(1)
    }
    console.log(process.argv[2] === 'stamp' ? stampOf(t) : stamped(t))
}
