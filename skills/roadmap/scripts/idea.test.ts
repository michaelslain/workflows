import { expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { approvedOn, ideaFile, ideasDir, ideasIn, itemsOf, notesFor, skeleton } from './idea.ts'

const home = () => ({ vault: mkdtempSync(join(tmpdir(), 'idea-')), base: 'work/Roadmap.base.jsonl' })
const filled = (approved = '') =>
    `---\ncreated: 2026-01-02\napproved:${approved && ` ${approved}`}\n---\n\n# far app\n\n## What we want and why\n\nIt works far away.\n\n## How it is built\n\nOne server.\n\n## Parts\n\n- a server; done when it answers\n- a screen; done when it shows\n`

test('a new note is not approved and not ready', () => {
    const md = skeleton('far app', 'make it work\nfar away', '2026-01-02')
    expect(md).toContain('> make it work\n> far away')
    expect(approvedOn(md)).toBeNull()
    expect(() => itemsOf('far app', md, 'd')).toThrow('nothing under')
})

test('its parts become items that name the idea', () => {
    expect(itemsOf('far app', filled(), '2026-01-03')).toEqual([
        'a server; done when it answers (idea: far app) (from: idea 2026-01-03)',
        'a screen; done when it shows (idea: far app) (from: idea 2026-01-03)',
    ])
    expect(ideasIn('- [ ] x (idea: far app) (from: y)\n- [ ] z (idea: far app)')).toEqual(['far app'])
    expect(ideasIn('- [ ] a good idea: do it (from: chat)')).toEqual([])
})

test('only an approved note reaches a ticket, without its properties', () => {
    const p = home()
    const items = '- [ ] a server (idea: far app) (from: y)'
    expect(notesFor(p, items).problems[0]).toContain('has no note')
    mkdirSync(ideasDir(p), { recursive: true })
    writeFileSync(ideaFile(p, 'far app'), filled())
    expect(notesFor(p, items)).toEqual({ notes: [], problems: ['the idea "far app" is not approved yet'] })
    writeFileSync(ideaFile(p, 'far app'), filled('"2026-01-03: yes"'))
    const { notes, problems } = notesFor(p, items)
    expect(problems).toEqual([])
    expect(notes[0].text).toStartWith('# far app')
    expect(notesFor(p, '- [ ] plain (from: chat)')).toEqual({ notes: [], problems: [] })
})

test('a name cannot leave the folder', () => {
    for (const bad of ['../x', 'a/b', '', '.hidden']) expect(() => ideaFile(home(), bad)).toThrow()
})
