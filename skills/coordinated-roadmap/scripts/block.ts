#!/usr/bin/env bun
// block: the coordinator's block from reference/coordinator.md and the project's own rules from its notes, stamped. The coordinator works in the
// cloud and cannot read this machine's files, so the block is all it knows of the workflow; the stamp
// is how the roadmap thread tells whether the one in the project's instructions is the current one.
//
//   block.ts          the block, `<stamp>` filled in, every other `<…>` above "This project only" left for the
//                     roadmap thread
//   block.ts stamp    the stamp alone: eight hex characters of the block's text
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { overlayFile, project } from '../../roadmap/scripts/project.ts'

const FILE = join(import.meta.dir, '..', 'reference', 'coordinator.md')

/** The fenced block of the reference file, as written. */
export function template(file = FILE): string {
    // the block is the file's ```text fence; the standing instructions above it are a plain fence
    const m = readFileSync(file, 'utf8').match(/```text\n([\s\S]*?)\n```/)
    if (!m) throw new Error(`${file}: no \`\`\`text block`)
    return m[1]
}
const section = (file: string, name: string): string => {
    if (!existsSync(file)) return ''
    const text = readFileSync(file, 'utf8').split(/^## /m).find(s => s.split('\n')[0].trim() === name)
    const body = (text ?? '').split('\n').slice(1).join('\n').trim()
    return /^none\b[.\s]*$/i.test(body) ? '' : body
}

/** What holds in this project alone, from its notes; '' when they hold nothing. */
export function projectRules(projectMd: string, coordinatedMd: string): string {
    const parts = [
        ['Nothing to try (the limits of the user\'s standing answer: a ticket outside them waits for their own OK)', section(coordinatedMd, 'Nothing to try')],
        ['Saved data (a ticket that touches this never lands on the standing answer where the rules here say it waits)', section(coordinatedMd, 'Saved data')],
        ['Only here (wins over everything above)', section(projectMd, 'Only here')],
    ].filter(([, body]) => body)
    return parts.length ? `\n\nThis project only\n\n${parts.map(([head, body]) => `${head}\n${body}`).join('\n\n')}` : ''
}

/** The whole block of the project this runs in. */
export function block(): string {
    const p = project()
    return template() + projectRules(overlayFile(p.slug, 'project.md'), overlayFile(p.slug, 'coordinated.md'))
}
export const stampOf = (text: string): string => createHash('sha256').update(text).digest('hex').slice(0, 8)
export const stamped = (text: string): string => text.replaceAll('<stamp>', stampOf(text))

if (import.meta.main) {
    const t = block()
    if (!t.includes('<stamp>')) {
        console.error('block: the block has no <stamp> line')
        process.exit(1)
    }
    console.log(process.argv[2] === 'stamp' ? stampOf(t) : stamped(t))
}
