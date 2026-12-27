#!/usr/bin/env bun
// verify: which verify skills a ticket's change needs. One is a markdown file that says how to check one kind of
// thing by using it. They are read by the ticket that needs them and by nothing else, so they are not in any
// session's list of skills. The ones for every project are in skills/ticket/verify/, a project's own in the verify/
// folder of its overlay.
//
//   verify.ts [--base <ref>]     run in the ticket's checkout: the ones whose `paths` the change touches, then the
//                                others with what each is for (base: main)
//   verify.ts --brief <file>     in a cloud thread, which has no overlay: the project's own come from its brief
//
// The top of each file:  paths: any | <glob>, <glob>     the files that call for it
//                        when: <one line>                what the change has to do for it to apply
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { findProject, overlayFile } from './project.ts'

export type Skill = { name: string; at: string; paths: string[]; when: string }

export const GLOBAL = join(import.meta.dir, '..', '..', 'ticket', 'verify')

export function parse(name: string, at: string, text: string): Skill {
    const line = (k: string) => text.match(new RegExp(`^${k}: *(.+)$`, 'm'))?.[1].trim()
    const [paths, when] = [line('paths'), line('when')]
    if (!paths || !when) throw new Error(`${at}: needs a "paths:" and a "when:" line at its top`)
    return { name, at, paths: paths.split(/,\s*/), when }
}

export const inFolder = (dir: string): Skill[] =>
    existsSync(dir)
        ? readdirSync(dir).filter(f => f.endsWith('.md')).sort().map(f => parse(f.slice(0, -3), join(dir, f), readFileSync(join(dir, f), 'utf8')))
        : []

/** A project's own verify skills as text for a brief, each under a heading `inBrief` finds. */
export const forBrief = (slug: string): { title: string; text: string }[] =>
    inFolder(overlayFile(slug, 'verify')).map(s => ({ title: `Verify skill: ${s.name}`, text: readFileSync(s.at, 'utf8').replace(/^---\n([\s\S]*?)\n---\n/, '$1\n') }))

export const inBrief = (brief: string): Skill[] =>
    brief.split(/^(?=# )/m).flatMap(s => {
        const name = s.match(/^# Verify skill: (\S+)/)?.[1]
        return name ? [parse(name, `the brief, "# Verify skill: ${name}"`, s)] : []
    })

/** Those whose paths the change touches. `any` is never sure: whether it applies is for the reader of `when`. */
export const touched = (skills: Skill[], files: string[]): Skill[] =>
    skills.filter(s => s.paths.some(p => p !== 'any' && files.some(f => new Bun.Glob(p).match(f))))

function changed(base: string): string[] {
    const git = (...a: string[]) => {
        const r = spawnSync('git', a, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
        if (r.status !== 0) throw new Error(`git ${a[0]}: ${r.stderr.trim()}`)
        return r.stdout.trim()
    }
    const from = git('merge-base', base, 'HEAD')
    return [...new Set(`${git('diff', '--name-only', from)}\n${git('ls-files', '--others', '--exclude-standard')}`.split('\n').filter(Boolean))]
}

if (import.meta.main) {
    const args = process.argv.slice(2)
    const flag = (k: string) => (args.includes(`--${k}`) ? args[args.indexOf(`--${k}`) + 1] : undefined)
    try {
        const brief = flag('brief')
        const slug = brief ? undefined : findProject()?.slug
        const all = [...inFolder(GLOBAL), ...(brief ? inBrief(readFileSync(brief, 'utf8')) : slug ? inFolder(overlayFile(slug, 'verify')) : [])]
        const files = changed(flag('base') ?? (brief ? 'origin/main' : 'main'))
        const must = touched(all, files)
        const show = (s: Skill) => console.log(`  ${s.name}: ${s.when}\n    ${s.at}`)
        console.log(must.length ? `the change touches (${files.length} files), so read and do:` : `no project check covers the ${files.length} changed files`)
        must.forEach(show)
        console.log('read and do each of these too when its line is true of the change:')
        all.filter(s => !must.includes(s)).forEach(show)
    } catch (e) {
        console.error(`verify: ${(e as Error).message}`)
        process.exit(1)
    }
}
