#!/usr/bin/env bun
// edits: the changes one machine makes to the shared system, kept so an update can put them back.
// Each edit is two files in ~/.claude/machine-edits/, which is never shared:
//   <name>.md      what this machine changes and why, in words. This is the edit; the patch is a copy of it.
//   <name>.patch   the same change as a diff against the shared files, replayed when it still fits.
//
//   edits.ts list                              one line per edit: its name, the files it touches, its first line
//   edits.ts record <name> --why "<words>" [<file>...]
//                                              save how the named files (paths under ~/.claude) differ from the
//                                              shared copy. With no files: every shared file that differs and
//                                              that no other edit already holds. --why is kept from the last
//                                              record when left out.
//   edits.ts replay                            after an update: put every edit back. `applied <name>` when its
//                                              patch fits; `redo <name>: …` (exit 1) when the shared file moved,
//                                              and the session redoes it from the .md and records it again.
//   edits.ts stray <commit>                    before an update overwrites them: shared files changed here since
//                                              that commit of the shared copy which no edit holds. Each is copied
//                                              to machine-edits/unrecorded/ and named, so nothing is lost.
//   edits.ts drop <name>                       forget an edit (the files keep their current content)
//
// The shared copy is the checkout the install script ran from (~/.claude/workflow/source), or $WORKFLOWS_REPO.
import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'

const HOME = process.env.HOME ?? ''
const CLAUDE = process.env.CLAUDE_HOME ?? join(HOME, '.claude')
const DIR = join(CLAUDE, 'machine-edits')
// what the install script copies, so what an edit may touch
const SHARED = ['skills', 'rules', 'agents', 'hooks', 'workflow/engine.json', 'workflow/writing-standard.md', 'WORKFLOW.md']
const SKIP = /(^|\/)(node_modules|__pycache__|\.DS_Store|\.trash|synced)(\/|$)|\.pyc$|^rules\/relay\.md$/

const die = (m: string): never => {
    console.error(`edits: ${m}`)
    process.exit(1)
}

function source(): string {
    const file = join(CLAUDE, 'workflow/source')
    const dir = process.env.WORKFLOWS_REPO ?? (existsSync(file) ? readFileSync(file, 'utf8').trim() : '')
    if (!dir || !existsSync(join(dir, 'skills'))) die('no shared copy to compare with: run the install script of the workflows checkout, or set WORKFLOWS_REPO')
    return dir
}

function walk(root: string, rel: string, out: string[]): void {
    const at = join(root, rel)
    if (!existsSync(at) || SKIP.test(rel)) return
    if (statSync(at).isDirectory()) for (const n of readdirSync(at)) walk(root, join(rel, n), out)
    else out.push(rel)
}

const names = (): string[] => (existsSync(DIR) ? readdirSync(DIR).filter(f => f.endsWith('.patch')).map(f => f.slice(0, -6)).sort() : [])
const filesOf = (name: string): string[] =>
    [...readFileSync(join(DIR, `${name}.patch`), 'utf8').matchAll(/^\+\+\+ b\/(.+)$/gm)].map(m => m[1])

/** How one file differs from the shared copy, as a patch with a/ and b/ paths; '' when it does not. */
function diffOf(src: string, rel: string): string {
    const a = existsSync(join(src, rel)) ? join(src, rel) : '/dev/null'
    const b = existsSync(join(CLAUDE, rel)) ? join(CLAUDE, rel) : '/dev/null'
    const r = spawnSync('diff', ['-u', '--label', `a/${rel}`, '--label', `b/${rel}`, a, b], { encoding: 'utf8' })
    if (r.status === 0) return ''
    if (r.status !== 1) die(`cannot compare ${rel}: ${r.stderr}`)
    return r.stdout
}

function main(): void {
    const [cmd, name, ...rest] = process.argv.slice(2)
    if (cmd === 'list') {
        for (const n of names()) {
            const md = join(DIR, `${n}.md`)
            const first = existsSync(md) ? readFileSync(md, 'utf8').split('\n').find(l => l.trim() && !l.startsWith('#')) ?? '' : '(no description)'
            console.log(`${n}\t${filesOf(n).join(', ')}\t${first.trim()}`)
        }
    } else if (cmd === 'record') {
        if (!name || !/^[a-z0-9][a-z0-9-]*$/.test(name)) die('record <name> --why "<words>" [<file>...]: the name is lowercase words joined by -')
        const whyAt = rest.indexOf('--why')
        const why = whyAt >= 0 ? rest[whyAt + 1] : undefined
        const given = rest.filter((_, i) => whyAt < 0 || (i !== whyAt && i !== whyAt + 1)).map(f => relative(CLAUDE, join(CLAUDE, f.replace(/^~\/\.claude\//, ''))))
        const src = source()
        const md = join(DIR, `${name}.md`)
        if (!why && !existsSync(md)) die('a new edit needs --why "<what this machine changes, and why>"')
        let files = given
        if (!files.length) {
            const held = new Set(names().filter(n => n !== name).flatMap(filesOf))
            const all: string[] = []
            for (const p of SHARED) {
                walk(CLAUDE, p, all)
                walk(src, p, all)
            }
            files = [...new Set(all)].filter(f => !held.has(f) && diffOf(src, f)).sort()
        }
        const patch = files.map(f => diffOf(src, f)).join('')
        if (!patch) die(files.length ? `${files.join(', ')}: the same as the shared copy` : 'nothing differs from the shared copy that another edit does not already hold')
        mkdirSync(DIR, { recursive: true })
        writeFileSync(join(DIR, `${name}.patch`), patch)
        if (why) writeFileSync(md, `# ${name}\n\n${why.trim()}\n`)
        console.log(`recorded ${name}: ${filesOf(name).join(', ')}`)
    } else if (cmd === 'replay') {
        let redo = 0
        for (const n of names()) {
            const patch = join(DIR, `${n}.patch`)
            const git = (...a: string[]) => spawnSync('git', ['apply', ...a, patch], { cwd: CLAUDE, encoding: 'utf8' })
            if (git('--check', '--reverse').status === 0) console.log(`kept ${n}`)
            else if (git('--check').status === 0 && git().status === 0) console.log(`applied ${n}`)
            else {
                redo++
                console.log(`redo ${n}: the shared files moved under it. Read ${join(DIR, `${n}.md`)}, make that change again in ${filesOf(n).join(', ')}, then edits.ts record ${n}`)
            }
        }
        if (!names().length) console.log('no machine edits')
        if (redo) process.exit(1)
    } else if (cmd === 'stray') {
        if (!name) die('stray <commit of the shared copy this machine was installed from>')
        const src = source()
        const held = new Set(names().flatMap(filesOf))
        const ls = spawnSync('git', ['-C', src, 'ls-tree', '-r', '--name-only', name, '--', ...SHARED], { encoding: 'utf8' })
        if (ls.status !== 0) die(`cannot read commit ${name} of ${src}`)
        for (const f of ls.stdout.split('\n').filter(f => f && !SKIP.test(f) && !held.has(f))) {
            const here = join(CLAUDE, f)
            // a link is compared by where it points, which the copy keeps
            if (!existsSync(here) || lstatSync(here).isSymbolicLink()) continue
            const was = spawnSync('git', ['-C', src, 'show', `${name}:${f}`], { encoding: 'buffer' })
            if (was.status !== 0 || was.stdout.equals(readFileSync(here))) continue
            const keep = join(DIR, 'unrecorded', f)
            mkdirSync(dirname(keep), { recursive: true })
            copyFileSync(here, keep)
            console.log(`stray ${f}: changed on this machine and held by no edit; its copy is ${keep}`)
        }
    } else if (cmd === 'drop') {
        if (!name || !names().includes(name)) die(`no edit "${name}"`)
        rmSync(join(DIR, `${name}.patch`))
        rmSync(join(DIR, `${name}.md`), { force: true })
        console.log(`dropped ${name}`)
    } else die('usage: edits.ts list | stray <commit> | record <name> --why "<words>" [<file>...] | replay | drop <name>')
}

if (import.meta.main) main()
