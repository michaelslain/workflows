#!/usr/bin/env bun
// init: what a project needs before its tickets can be built in cloud threads, for /cloud-init.
//   bun init.ts                        where it stands and every change that would be made. Changes nothing
//   bun init.ts --checked <name>       a cloud thread in environment <name> was seen to load the workflow: record it
//   bun init.ts --on | --off           build tickets started from now on in the cloud, or on this machine
// Lines: `ok:` in place, `need:` missing (what follows `//` fixes it), `note:` worth telling the user,
// `change:` what the next step writes, `next:` the one step to do now.
import { spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { allProjects, cloudBlockers, overlayFile, project, type Project } from '../../roadmap/scripts/project.ts'

export type Facts = { origin: string | null; visibility: string | null; canPush: boolean; behind: number | null; ahead: number | null }

function factsOf(p: Project): Facts {
    const run = (cmd: string, ...a: string[]) => spawnSync(cmd, a, { cwd: p.repo, encoding: 'utf8', timeout: 30_000, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } })
    const url = run('git', 'remote', 'get-url', 'origin')
    if (url.status !== 0) return { origin: null, visibility: null, canPush: false, behind: null, ahead: null }
    const view = run('gh', 'repo', 'view', '--json', 'visibility,viewerPermission')
    const seen = view.status === 0 ? (JSON.parse(view.stdout) as { visibility: string; viewerPermission: string }) : null
    const fetched = run('git', 'fetch', '-q', 'origin', 'main').status === 0
    const count = (range: string) => (fetched ? Number(run('git', 'rev-list', '--count', range).stdout) : null)
    return {
        origin: url.stdout.trim(),
        visibility: seen?.visibility.toLowerCase() ?? null,
        canPush: /ADMIN|MAINTAIN|WRITE/.test(seen?.viewerPermission ?? ''),
        behind: count('main..FETCH_HEAD'),
        ahead: count('FETCH_HEAD..main'),
    }
}

export function lines(p: Project, f: Facts, known: string | null = null): string[] {
    const out: string[] = []
    if (!f.origin) return ['need: a GitHub repo // ask the user for its link, then git remote add origin <link>; creating or pushing one needs their yes', 'next: the repo link']
    if (!/github\.com[:/]/.test(f.origin)) return [`need: a remote on GitHub; origin is ${f.origin} // cloud threads clone from GitHub only`, 'next: the repo link']
    out.push(`ok: origin ${f.origin}${f.visibility ? ` (${f.visibility})` : ''}`)
    if (!f.canPush) out.push('need: push access to it // gh auth status shows the account in use')
    if (f.visibility === 'public') out.push('note: the repo is public, so a ticket\'s branch can be seen while it is being built')
    if (f.behind === null) out.push('need: a main branch on origin // it is empty, or cannot be read; pushing needs the user\'s yes')
    else if (f.behind) out.push(`need: this checkout is ${f.behind} commit(s) behind origin's main // git pull --ff-only`)
    if (f.ahead) out.push(`note: ${f.ahead} commit(s) here are not on GitHub yet; cloud tickets build without them until the next push`)
    if (!p.push) out.push('note: main is pushed only when the user says so here, and a cloud ticket builds from GitHub\'s main: one that needs work landed since the last push waits for that push')
    out.push(p.cloud ? `ok: CI gate "${p.cloud.check}" (in use: ${p.mode === 'cloud' ? 'yes' : 'no, the landing tests on this machine'})` : 'note: no CI gate, so landings are tested on this machine; nothing to do')
    if (out.some(l => l.startsWith('need:'))) return [...out, 'next: the first need above']
    if (!p.cloudEnvironment)
        return [
            ...out,
            `need: one check that this project's cloud threads start with the workflow // SKILL.md, "The environment"${known ? `; the environment "${known}" exists already, another project here uses it` : ''}`,
            'change: project.json "cloudEnvironment", once checked',
            'next: the environment',
        ]
    out.push(`ok: cloud environment "${p.cloudEnvironment}" was checked`)
    return p.tickets === 'cloud'
        ? [...out, 'ok: tickets started from now on are built in the cloud', 'next: nothing; --off goes back to this machine']
        : [...out, 'change: project.json "tickets": "local" becomes "cloud", for tickets started from now on',
              'change: on GitHub, each cloud ticket pushes a branch claude/…, deleted there once the ticket landed', 'next: init.ts --on']
}

function set(p: Project, key: string, value: unknown) {
    const file = overlayFile(p.slug, 'project.json')
    const raw = JSON.parse(readFileSync(file, 'utf8'))
    raw[key] = value
    writeFileSync(file, `${JSON.stringify(raw, null, 4)}\n`)
}

if (import.meta.main) {
    const [cmd, arg] = process.argv.slice(2)
    try {
        const p = project()
        if (!cmd) {
            console.log(`${p.name} (${p.slug}): tickets are built ${p.tickets === 'cloud' ? 'in the cloud' : 'on this machine'}`)
            for (const l of lines(p, factsOf(p), allProjects().find(o => o.cloudEnvironment)?.cloudEnvironment ?? null)) console.log(l)
        } else if (cmd === '--checked') {
            if (!arg || arg.startsWith('--')) throw new Error('--checked needs the environment\'s name')
            set(p, 'cloudEnvironment', arg)
            const left = cloudBlockers({ ...p, cloudEnvironment: arg })
            console.log(`${p.slug}: cloud environment "${arg}" recorded${left.length ? `; still needed: ${left.join('; ')}` : ''}`)
        } else if (cmd === '--on' || cmd === '--off') {
            const r = spawnSync('bun', [join(import.meta.dir, '../../roadmap/scripts/project.ts'), 'tickets', cmd === '--on' ? 'cloud' : 'local'], { cwd: p.repo, encoding: 'utf8' })
            process.stdout.write(r.stdout)
            process.stderr.write(r.stderr)
            process.exitCode = r.status ?? 1
        } else throw new Error(`unknown option ${cmd}: use --checked <name>, --on, --off, or nothing`)
    } catch (e) {
        console.error(`cloud-init: ${(e as Error).message}`)
        process.exit(1)
    }
}
