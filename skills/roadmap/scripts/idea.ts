#!/usr/bin/env bun
// idea: the note a big idea gets before it becomes tickets: what we want and why, then how it is built, then its
// parts. It is a note in the vault, in ideas/ beside the Roadmap, where the user reads and edits it. Every ticket of the
// idea carries the note whole (tk goal, cloud.ts brief). reference/ideas.md says when an idea gets one.
//
//   idea.ts new "<name>" --words "<the user's words>"      write the empty note and print its path
//   idea.ts approve "<name>" --words "<their yes>"         mark it approved and print its parts as Roadmap items
//   idea.ts list                                           every idea of the project, and whether it is approved
//
// An item belongs to an idea when it says `(idea: <name>)`.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { project, type Project } from './project.ts'

type Home = Pick<Project, 'vault' | 'base'>
export const SECTIONS = ['What we want and why', 'How it is built', 'Parts'] as const

export const ideasDir = (p: Home): string => join(p.vault, dirname(p.base), 'ideas')
export function ideaFile(p: Home, name: string): string {
    if (!/^[\p{L}\p{N}][\p{L}\p{N} _-]*$/u.test(name)) throw new Error(`"${name}" is not an idea's name: letters, digits, spaces and dashes`)
    return join(ideasDir(p), `${name}.md`)
}
export const ideasIn = (items: string): string[] => [...new Set([...items.matchAll(/\(idea: ([^()]+)\)/g)].map(m => m[1].trim()))]

export const skeleton = (name: string, words: string, date: string): string =>
    `---\ncreated: ${date}\napproved:\n---\n\n# ${name}\n\n${words.trim().split('\n').map(l => `> ${l}`).join('\n')}\n\n${SECTIONS.map(s => `## ${s}\n`).join('\n')}`

/** The text under each heading, by heading. */
const parts = (md: string): Map<string, string> => new Map(md.split(/^## /m).slice(1).map(s => [s.split('\n')[0].trim(), s.split('\n').slice(1).join('\n').trim()]))
export const approvedOn = (md: string): string | null => md.match(/^---\n[\s\S]*?^approved: *(\S.*)$[\s\S]*?^---$/m)?.[1].trim() ?? null

/** Its parts as Roadmap items, or why it is not ready to become tickets. */
export function itemsOf(name: string, md: string, date: string): string[] {
    const by = parts(md)
    const empty = SECTIONS.filter(s => !by.get(s))
    if (empty.length) throw new Error(`"${name}" has nothing under ${empty.map(s => `"${s}"`).join(' and ')}`)
    const lines = by.get('Parts')!.split('\n').filter(l => /^- /.test(l)).map(l => l.slice(2).trim())
    if (!lines.length) throw new Error(`"${name}" lists no parts: one "- " line for each piece that can land on its own`)
    return lines.map(l => `${l} (idea: ${name}) (from: idea ${date})`)
}

/** The notes the items name, for a ticket's goal. One that is missing or not approved is a problem, not a note. */
export function notesFor(p: Home, items: string): { notes: { name: string; text: string }[]; problems: string[] } {
    const notes: { name: string; text: string }[] = []
    const problems: string[] = []
    for (const name of ideasIn(items)) {
        const file = ideaFile(p, name)
        const text = existsSync(file) ? readFileSync(file, 'utf8') : null
        if (!text) problems.push(`the idea "${name}" has no note at ${file}`)
        else if (!approvedOn(text)) problems.push(`the idea "${name}" is not approved yet`)
        else notes.push({ name, text: text.replace(/^---\n[\s\S]*?\n---\n/, '').trim() })
    }
    return { notes, problems }
}

if (import.meta.main) {
    const [cmd, name] = process.argv.slice(2)
    const i = process.argv.indexOf('--words')
    const words = i > 0 ? process.argv[i + 1] : undefined
    const date = new Date().toLocaleDateString('sv')
    try {
        const p = project()
        if (cmd === 'list') {
            const dir = ideasDir(p)
            const all = existsSync(dir) ? readdirSync(dir).filter(f => f.endsWith('.md')) : []
            for (const f of all) console.log(`${f.slice(0, -3)}: ${approvedOn(readFileSync(join(dir, f), 'utf8')) ? 'approved' : 'waits for their yes'}`)
            if (!all.length) console.log('no ideas')
        } else if (cmd === 'new' && name && words) {
            const file = ideaFile(p, name)
            if (existsSync(file)) throw new Error(`${file} is there already: continue it`)
            mkdirSync(dirname(file), { recursive: true })
            writeFileSync(file, skeleton(name, words, date))
            console.log(file)
        } else if (cmd === 'approve' && name && words) {
            const file = ideaFile(p, name)
            if (!existsSync(file)) throw new Error(`no idea at ${file}`)
            const md = readFileSync(file, 'utf8')
            const items = itemsOf(name, md, date)
            if (!approvedOn(md)) {
                const marked = md.replace(/^approved:.*$/m, () => `approved: ${JSON.stringify(`${date}: ${words.replace(/\s+/g, ' ').trim()}`)}`)
                if (!approvedOn(marked)) throw new Error(`${file} has no "approved:" line in its properties: put it back, empty`)
                writeFileSync(file, marked)
            }
            for (const l of items) console.log(l)
        } else throw new Error('commands: new "<name>" --words "<…>", approve "<name>" --words "<…>", list')
    } catch (e) {
        console.error(`idea: ${(e as Error).message}`)
        process.exit(1)
    }
}
