#!/usr/bin/env bun
// project: which project a roadmap command is for, and the line between the engine and a project.
// The engine (the skills, scripts, rules and hooks under ~/.claude) is global: it holds no project's
// names, paths, ports or commands. Each project's own facts live in its overlay, one folder
// ~/.claude/roadmap-projects/<slug>/ (TK_PROJECTS overrides) made from ../template/:
//   project.json      config (read here, by tk, mq and dash)
//   project.md        notes: gates, sorter evidence, traps, and `## Only here` for rules of this project alone
//   coordinated.json  ticket cap and dashboard page of the coordinated roadmap
//   coordinated.md    how its links are made and what has nothing to try
//
// Resolution, first hit wins:
//   TK_PROJECT=<slug>                     that project
//   TK_REPO=<dir>                         the project whose repo is <dir>; with TK_PROJECT too, that
//                                         project with its repo swapped for <dir> (the scratch-testing seam)
//   the cwd's main checkout               the project whose repo it is (any worktree of it resolves
//                                         to the main checkout through git's common dir)
//   cwd outside any git repo              the only project, when there is exactly one
// No project found is an error from project(), null from findProject().
// TK_VAULT then overrides the vault of whichever project resolved.
//
//   bun project.ts                        the resolved project as JSON (exit 1 when none)
//   bun project.ts list                   every project: slug, repo, Roadmap path
//   bun project.ts check [<slug>]         validate a config: repo is a main checkout on `main`,
//                                         vault and notes exist, remote matches `push`, .claude/ ignored
//   bun project.ts next [<dir>]           what the repo of <dir> (default: the cwd) needs before it can run
//                                         a Roadmap: a set up, an update, or nothing. Changes nothing
//   bun project.ts tickets [cloud|local]  where a ticket started from now on is built: a thread on this
//                                         machine, or a cloud thread (/cloud-init sets that up); no word: prints it
//   bun project.ts sync [--all]           bring the overlay up to the template: add each missing notes
//                                         section (as `none`) and config key (as its default), print what
//                                         was added, and print `Only here` lines two projects share; ends
//                                         with `machine rules:`, the path of this machine's rules or none
//   bun project.ts leaks [--staged]       fail when an engine file names something of one project (its
//                                         repo, vault, gate, env variables, or a word its config lists
//                                         under "own"); --staged checks only what the commit holds
//   bun project.ts edit-engine            mark this session as allowed to edit the engine (the guardrails
//                                         hook records it; run only from /workflow-edit)
import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, readdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'

const HOME = homedir()
// the folder the engine lives in; TK_ENGINE points the leak check and sync at a scratch copy (tests)
const CLAUDE = process.env.TK_ENGINE ? resolve(process.env.TK_ENGINE) : join(HOME, '.claude')
export const PROJECTS = process.env.TK_PROJECTS ? resolve(process.env.TK_PROJECTS) : join(HOME, '.claude/roadmap-projects')
/** A file of a project's overlay: project.json, project.md, coordinated.json or coordinated.md. */
export const overlayFile = (slug: string, name: string): string => join(PROJECTS, slug, name)
// which paths are the engine, shared with hooks/guardrails.py
export const ENGINE = join(CLAUDE, 'workflow/engine.json')
// the template a new project's files are copied from (/roadmap-ticket-init)
export const TEMPLATE = join(import.meta.dir, '..', 'template')
// The Roadmap's columns. The first four hold the tickets nobody builds yet: one ranked queue (`order`
// runs through all four), called `queued` as a whole by tk and its readers. ready: can start now;
// waiting: needs another ticket or something outside first; question: needs the user's answer first;
// back burner: the user paused it. The card's `reason` says what it waits for, asks or was paused for.
export const QUEUED = ['ready', 'waiting', 'question', 'back burner'] as const
export type Queued = (typeof QUEUED)[number]
export const COLUMNS = [...QUEUED, 'in progress', 'landed'] as const


export type Design = {
    // files the ticket's own session reads whole before its first UI edit; in the overlay a path of
    // the repo is written relative to it
    read: string[]
    // repo globs of the files that are UI
    ui: string[]
    // a command run in the worktree that exits 0 when the UI follows the design system; null: none
    check: string | null
}

export type Project = {
    slug: string
    name: string
    // the repo's main checkout, absolute
    repo: string
    // the vault holding the Roadmap, absolute
    vault: string
    // the Roadmap base, vault-relative
    base: string
    // the letters a ticket id starts with (T12, W3): one to three capitals, different for each project on
    // a machine so an id names its project; a bare number given to tk takes it
    prefix: string
    // where the gate of a landing runs: 'local' runs `mergeGate` on this machine; 'cloud' has the repo's CI
    // run it and reads the check `cloud` names. `project.ts mode` switches it
    mode: 'local' | 'cloud'
    // the CI check that is the gate in cloud mode (the job name of the repo's workflow for pushes to
    // gate/**); null: the project has no CI gate and stays local
    cloud: { check: string } | null
    // where a ticket started from now on is built: 'local' in a thread on this machine, 'cloud' in a cloud thread
    // of the Claude project. `project.ts tickets` switches it; a ticket already running stays where it is
    tickets: 'local' | 'cloud'
    // the cloud environment those threads run in, once one was checked to load the workflow (/cloud-init); null:
    // none was, and tickets stay local
    cloudEnvironment: string | null
    // true: the roadmap session pushes main to origin when the merge queue empties
    push: boolean
    // true: an issue on GitHub that a landed ticket fixed is answered and closed from the user's account (issues.ts)
    closeIssues: boolean
    // the test-lock label of the pre-push test run (mq push-decision); null when the repo has none
    pushTestLabel: string | null
    // what a ticket that changes the UI must read and pass (tk waits checks both); null: no design skill
    design: Design | null
    // the merge verify land.ts runs on a merged tip ($M is the merge), and the text its log's last line
    // holds when it passed; null: land.ts refuses and the roadmap session lands by hand (reference/landing.md)
    mergeGate: { cmd: string; pass: string | string[] } | null
    // the command that runs the Bismuth CLI, which reads and writes the Roadmap base; default the
    // installed `bismuth`. A path in it may start with ~/
    cli: string[]
    // the repo's machine-wide test lock, which mq and the dashboard read to estimate waits: the script
    // that declares DEFAULT_SLOTS, and the variable that overrides it; null: tests run one at a time
    testLock: { script: string; slotsEnv: string | null } | null
    // the project's notes file, absolute
    notes: string
    /** product.md and security.md of its overlay, those that exist: private, read by every ticket. */
    docs: string[]
    // words that belong to this project alone (an env prefix, a script name, a port), which the leak
    // check refuses in the engine on top of the paths and commands above
    own: string[]
    // how the names of the folders its tests make in the temp folder start; temps.ts removes old empty ones
    testTemp: string[]
}

function designOf(file: string, repo: string, d?: Partial<Design> | null): Design | null {
    if (!d) return null
    if (!d.read?.length || !d.ui?.length) throw new Error(`${file}: "design" needs "read" and "ui" lists`)
    // a path that starts with neither / nor ~ is a file of the repo itself
    return { read: d.read.map(f => (/^[~/]/.test(f) ? expand(f) : join(repo, f))), ui: d.ui, check: d.check ?? null }
}

const expand = (p: string): string => resolve(p.startsWith('~/') ? join(HOME, p.slice(2)) : p)

/** A ticket id of any project: its prefix, then its number. */
export const TICKET_ID = '[A-Z]{1,3}\\d+'
export const isTicketId = (s: string): boolean => new RegExp(`^${TICKET_ID}$`).test(s)
/** The number of a ticket id, whatever its prefix. */
export const ticketNum = (id: string): number => Number(id.replace(/^\D+/, ''))
/** The ticket ids of one project that a line of text names. */
export const ticketIdsIn = (text: string, prefix: string): string[] => [...new Set(text.match(new RegExp(`\\b${prefix}\\d+\\b`, 'g')) ?? [])]

function prefixOf(file: string, raw: unknown): string {
    if (raw === undefined || raw === null) return 'T'
    if (typeof raw !== 'string' || !/^[A-Z]{1,3}$/.test(raw)) throw new Error(`${file}: "prefix" is one to three capital letters`)
    return raw
}

// the private pages a project keeps beside its notes: who it is for and what it is, and what it protects from whom
const DOCS = ['product.md', 'security.md']
export const docsOf = (slug: string): string[] => DOCS.map(f => overlayFile(slug, f)).filter(f => existsSync(f))

function load(file: string): Project {
    const raw = JSON.parse(readFileSync(file, 'utf8')) as Partial<Project>
    const slug = basename(dirname(file))
    for (const k of ['name', 'repo', 'vault', 'base'] as const)
        if (typeof raw[k] !== 'string' || !raw[k]) throw new Error(`${file}: "${k}" is missing`)
    return {
        slug,
        name: raw.name!,
        repo: expand(raw.repo!),
        vault: expand(raw.vault!),
        base: raw.base!,
        prefix: prefixOf(file, raw.prefix),
        mode: raw.mode === 'cloud' && raw.cloud?.check ? 'cloud' : 'local',
        cloud: raw.cloud?.check ? { check: raw.cloud.check } : null,
        tickets: raw.tickets === 'cloud' && raw.cloudEnvironment ? 'cloud' : 'local',
        cloudEnvironment: raw.cloudEnvironment ?? null,
        push: raw.push ?? true,
        pushTestLabel: raw.pushTestLabel ?? null,
        design: designOf(file, expand(raw.repo!), raw.design),
        mergeGate: raw.mergeGate?.cmd && raw.mergeGate.pass ? raw.mergeGate : null,
        cli: (raw.cli?.length ? raw.cli : ['bismuth']).map(a => (a.startsWith('~/') ? expand(a) : a)),
        testLock: raw.testLock?.script ? { script: raw.testLock.script, slotsEnv: raw.testLock.slotsEnv ?? null } : null,
        notes: overlayFile(slug, 'project.md'),
        docs: docsOf(slug),
        own: raw.own ?? [],
        testTemp: raw.testTemp ?? [],
        closeIssues: raw.closeIssues === true,
    }
}

export function allProjects(): Project[] {
    if (!existsSync(PROJECTS)) return []
    return readdirSync(PROJECTS)
        .filter(d => existsSync(overlayFile(d, 'project.json')))
        .sort()
        .map(d => load(overlayFile(d, 'project.json')))
}

function mainCheckoutOf(dir: string): string | null {
    const r = spawnSync('git', ['-C', dir, 'rev-parse', '--path-format=absolute', '--git-common-dir'], {
        encoding: 'utf8',
    })
    return r.status === 0 ? dirname(r.stdout.trim()) : null
}

type Found = { project: Project | null; repo: string | null; why: string }

function find(): Found {
    const all = allProjects()
    const bySlug = (s: string) => all.find(p => p.slug === s) ?? null
    const byRepo = (r: string) => all.find(p => p.repo === r) ?? null
    const env = process.env
    if (env.TK_PROJECT) {
        const p = bySlug(env.TK_PROJECT)
        const repo = env.TK_REPO ? resolve(env.TK_REPO) : null
        return { project: p && repo ? { ...p, repo } : p, repo, why: `TK_PROJECT=${env.TK_PROJECT}` }
    }
    if (env.TK_REPO) {
        const repo = resolve(env.TK_REPO)
        const hit = byRepo(repo)
        if (hit) return { project: hit, repo, why: `TK_REPO=${repo}` }
        return { project: null, repo, why: `TK_REPO=${repo}: no project has this repo` }
    }
    const repo = mainCheckoutOf(process.cwd())
    // outside any repo (a dashboard started from ~): the only project there is, if there is one
    if (!repo) return { project: all.length === 1 ? all[0] : null, repo: null, why: 'outside any git repo' }
    return { project: byRepo(repo), repo, why: `cwd repo ${repo}` }
}

const withEnv = (p: Project): Project => (process.env.TK_VAULT ? { ...p, vault: resolve(process.env.TK_VAULT) } : p)

/** The project this command is for, or null (mq works without one). */
export function findProject(): Project | null {
    const f = find()
    return f.project && withEnv(f.project)
}

/** The project this command is for; throws a message naming the fix when there is none. */
export function project(): Project {
    const f = find()
    if (f.project) return withEnv(f.project)
    const known = allProjects()
        .map(p => `${p.slug} (${p.repo})`)
        .join(', ')
    if (process.env.TK_PROJECT) throw new Error(`no project "${process.env.TK_PROJECT}" in ${PROJECTS}; set up: ${known}`)
    if (!f.repo) throw new Error(`outside any git repo: run this from a project's repo, or set TK_PROJECT to one of ${known}`)
    throw new Error(
        `no Roadmap is set up for ${f.repo}: run /roadmap-init there, or run this from inside a set-up repo (${known})`,
    )
}

/** Why this project's tickets cannot run in the cloud, one line each; none: they can. */
export function cloudBlockers(p: Project): string[] {
    const url = spawnSync('git', ['-C', p.repo, 'remote', 'get-url', 'origin'], { encoding: 'utf8' })
    const out: string[] = []
    if (url.status !== 0) out.push('the repo has no remote `origin`, and a cloud thread clones from there')
    else if (!/github\.com[:/]/.test(url.stdout)) out.push(`its remote is not on GitHub (${url.stdout.trim()})`)
    if (!p.cloudEnvironment) out.push('no cloud environment was checked yet (/cloud-init)')
    return out
}

function check(p: Project): string[] {
    const bad: string[] = []
    const git = (...a: string[]) => spawnSync('git', ['-C', p.repo, ...a], { encoding: 'utf8' })
    if (!existsSync(p.repo)) return [`repo ${p.repo} does not exist`]
    const main = mainCheckoutOf(p.repo)
    if (main !== p.repo) bad.push(`repo ${p.repo} is not a main checkout (its main checkout is ${main ?? 'none'})`)
    if (git('rev-parse', '--verify', '--quiet', 'refs/heads/main').status !== 0) bad.push('the repo has no branch `main`')
    const origin = git('remote', 'get-url', 'origin').status === 0
    if (p.push && !origin) bad.push('"push": true but the repo has no remote `origin`')
    if (git('check-ignore', '-q', '.claude/coord/x').status !== 0) bad.push('.claude/ is not gitignored in the repo')
    if (!existsSync(p.vault)) bad.push(`vault ${p.vault} does not exist`)
    if (!existsSync(p.notes)) bad.push(`notes ${p.notes} do not exist`)
    // the files whose top lines a script reads (verify.ts, routines.ts)
    const tops = { verify: ['paths', 'when'], routines: ['every', 'model', 'effort', 'minutes'] }
    for (const [folder, keys] of Object.entries(tops)) {
        const dir = overlayFile(p.slug, folder)
        for (const f of existsSync(dir) ? readdirSync(dir).filter(f => f.endsWith('.md')) : []) {
            const top = readFileSync(join(dir, f), 'utf8').match(/^---\n([\s\S]*?)\n---\n/)?.[1] ?? ''
            for (const k of keys) if (!new RegExp(`^${k}: *\\S`, 'm').test(top)) bad.push(`${folder}/${f} has no "${k}:" line at its top`)
        }
    }
    for (const f of p.design?.read ?? []) if (!existsSync(f)) bad.push(`design file ${f} does not exist`)
    if (!p.base.endsWith('.base.jsonl')) bad.push(`base ${p.base} is not a .base.jsonl path`)
    const clash = allProjects().filter(o => o.slug !== p.slug && (o.repo === p.repo || (o.vault === p.vault && o.base === p.base)))
    for (const o of clash) bad.push(`shares its repo or Roadmap with project ${o.slug}`)
    if (p.mode === 'cloud' && !origin) bad.push('"mode": "cloud" but the repo has no remote `origin` for CI to run on')
    if (p.tickets === 'cloud') for (const why of cloudBlockers(p)) bad.push(`"tickets": "cloud" but ${why}`)
    for (const o of allProjects().filter(o => o.slug !== p.slug && o.prefix === p.prefix))
        console.error(`note: ${p.slug} and ${o.slug} both number tickets ${p.prefix}<n>; give one a "prefix" of its own in project.json before both run at once`)
    return bad
}

// ---- sync: bring an overlay up to the template --------------------------------------------------

// what a config key means when a project.json leaves it out; sync writes these, load() applies the same
const CONFIG_DEFAULTS: Record<string, unknown> = {
    prefix: 'T', mode: 'local', cloud: null, tickets: 'local', cloudEnvironment: null, push: true, closeIssues: false, pushTestLabel: null, mergeGate: null, design: null, cli: ['bismuth'], testLock: null, own: [], heavy: [], testApp: [], testTemp: [],
}
const sections = (md: string): string[] => [...md.matchAll(/^## (.+)$/gm)].map(m => m[1].trim())

function syncNotes(slug: string, name: string, title: string, repo: string): string[] {
    const template = readFileSync(join(TEMPLATE, name), 'utf8')
    const file = overlayFile(slug, name)
    if (!existsSync(file)) {
        writeFileSync(file, template.replaceAll('<Name>', title).replaceAll('<repo>', repo))
        return [`${name} (new, from the template)`]
    }
    const md = readFileSync(file, 'utf8')
    const have = new Set(sections(md))
    const missing = sections(template).filter(h => !have.has(h))
    if (missing.length) writeFileSync(file, md.replace(/\s*$/, '\n') + missing.map(h => `\n## ${h}\n\nnone\n`).join(''))
    return missing.map(h => `${name} "## ${h}"`)
}

function syncConfig(slug: string, name: string, defaults: Record<string, unknown>): string[] {
    const file = overlayFile(slug, name)
    const raw = existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>) : {}
    const missing = Object.keys(defaults).filter(k => !(k in raw))
    for (const k of missing) raw[k] = defaults[k]
    if (missing.length || !existsSync(file)) writeFileSync(file, JSON.stringify(raw, null, 4) + '\n')
    return missing.map(k => `${name} "${k}"`)
}

/** The lines under `## Only here` of a project's notes that say something. */
function onlyHere(p: Project): string[] {
    if (!existsSync(p.notes)) return []
    const m = readFileSync(p.notes, 'utf8').match(/^## Only here\n([\s\S]*?)(?=^## |(?![\s\S]))/m)
    return (m?.[1] ?? '').split('\n').map(l => l.trim()).filter(l => l && l !== 'none')
}

function sync(ps: Project[]): void {
    const coordinated = JSON.parse(readFileSync(join(TEMPLATE, 'coordinated.json'), 'utf8')) as Record<string, unknown>
    for (const p of ps) {
        const added = [
            ...syncConfig(p.slug, 'project.json', CONFIG_DEFAULTS),
            ...syncNotes(p.slug, 'project.md', p.name, p.repo),
            ...syncConfig(p.slug, 'coordinated.json', coordinated),
            ...syncNotes(p.slug, 'coordinated.md', p.name, p.repo),
        ]
        console.log(added.length ? `sync: ${p.slug} added ${added.join(', ')}` : `sync: ${p.slug} matches the template`)
    }
    // a line two projects both keep under `Only here` is probably the engine's: file it for promotion
    const seen = new Map<string, string[]>()
    for (const p of allProjects()) for (const l of onlyHere(p)) seen.set(l, [...(seen.get(l) ?? []), p.slug])
    // a line that names a path or word of its project cannot be the engine's, however many keep it
    const named = allProjects().flatMap(ownTerms)
    for (const [l, slugs] of seen)
        if (slugs.length > 1 && !named.some(t => l.includes(t))) console.log(`promote? ${slugs.join(' + ')} both keep: ${l}`)
    installCommitCheck()
}

// the ~/.claude repo refuses a commit that puts a project's names into the engine
function installCommitCheck(): void {
    const hooks = join(CLAUDE, '.git/hooks')
    const hook = join(hooks, 'pre-commit')
    if (!existsSync(hooks) || existsSync(hook)) return
    writeFileSync(hook, '#!/bin/sh\n# installed by project.ts sync\nexec bun "$HOME/.claude/skills/roadmap/scripts/project.ts" leaks --staged\n')
    chmodSync(hook, 0o755)
    console.log('sync: installed the leak check as the pre-commit hook of ~/.claude')
}

// ---- next: what a repo needs, for a session that knows nothing of the workflow -------------------

/** What `sync` would add to a project's files, without adding it. */
function missingFromTemplate(slug: string): string[] {
    const coordinated = JSON.parse(readFileSync(join(TEMPLATE, 'coordinated.json'), 'utf8')) as Record<string, unknown>
    const keys = (name: string, defaults: Record<string, unknown>) => {
        const file = overlayFile(slug, name)
        if (!existsSync(file)) return [name]
        const raw = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>
        return Object.keys(defaults).filter(k => !(k in raw)).map(k => `${name} "${k}"`)
    }
    const notes = (name: string) => {
        const file = overlayFile(slug, name)
        if (!existsSync(file)) return [name]
        const have = new Set(sections(readFileSync(file, 'utf8')))
        return sections(readFileSync(join(TEMPLATE, name), 'utf8')).filter(h => !have.has(h)).map(h => `${name} "## ${h}"`)
    }
    return [...keys('project.json', CONFIG_DEFAULTS), ...notes('project.md'), ...keys('coordinated.json', coordinated), ...notes('coordinated.md')]
}

/** Whether this machine has the newest shared workflow, and the command that brings it there. */
function machineNext(): string[] {
    if (existsSync(join(CLAUDE, 'skills/update-workflows'))) return ['workflow: this machine is where it is written, so it is the newest']
    const read = (f: string) => (existsSync(join(CLAUDE, 'workflow', f)) ? readFileSync(join(CLAUDE, 'workflow', f), 'utf8').trim() : '')
    const [src, from] = [read('source'), read('installed-from')]
    if (!src || !from || !existsSync(src)) return ['workflow: its version is unknown (no checkout of the workflows repo is recorded here)']
    const git = (...a: string[]) => spawnSync('git', ['-C', src, ...a], { encoding: 'utf8', timeout: 20_000, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } })
    const fetched = git('fetch', '-q', 'origin', 'main').status === 0
    const n = git('rev-list', '--count', `${from}..${fetched ? 'FETCH_HEAD' : 'HEAD'}`)
    if (n.status !== 0) return [`workflow: its version is unknown (${from} is not in ${src})`]
    const behind = Number(n.stdout.trim())
    if (behind) return [`workflow: ${behind} change(s) behind the shared version`, `do: cd "${src}" && git pull && bash install.sh`]
    return [fetched ? 'workflow: the newest' : 'workflow: as new as its checkout (the shared version could not be reached)']
}

function next(dir: string): string[] {
    const out = machineNext()
    const repo = mainCheckoutOf(dir)
    if (!repo) return [...out, `repo: ${dir} is not in a git repo, so it cannot have a Roadmap`]
    const real = (p: string) => (existsSync(p) ? realpathSync(p) : p)
    const p = allProjects().find(x => real(x.repo) === real(repo))
    if (!p) {
        const git = (...a: string[]) => spawnSync('git', ['-C', repo, ...a], { encoding: 'utf8' })
        const first: string[] = []
        if (git('rev-parse', '--verify', '--quiet', 'refs/heads/main').status !== 0) first.push('note: the repo has no branch `main`, and branches land there')
        const dirty = git('status', '--porcelain').stdout.split('\n').filter(Boolean).length
        if (dirty) first.push(`note: ${dirty} uncommitted file(s); a ticket builds from what is committed on main and does not see them`)
        return [...out, `repo: ${repo} is not set up`, ...first, `do: /roadmap-init in ${repo}`]
    }
    const bad = check(p)
    const missing = missingFromTemplate(p.slug)
    out.push(`repo: ${repo} is set up as "${p.slug}"`)
    for (const b of bad) out.push(`bad: ${b}`)
    if (bad.length) out.push(`do: /roadmap-init in ${repo}, which repairs what is there`)
    if (missing.length) out.push(`behind: its files lack ${missing.join(', ')}`, `do: cd "${repo}" && bun ~/.claude/skills/roadmap/scripts/project.ts sync`)
    if (!bad.length && !missing.length) out.push('ready: /roadmap in a session there, or /coordinated-roadmap in a Claude project')
    return out
}

// ---- leaks: the engine names nothing of one project -------------------------------------------

type Engine = { paths: string[]; skip: string[] }
export function engine(): Engine {
    return existsSync(ENGINE) ? (JSON.parse(readFileSync(ENGINE, 'utf8')) as Engine) : { paths: [], skip: [] }
}

const TEXT = /\.(md|ts|tsx|js|mjs|py|sh|json|html|css|txt)$|\/[^./]+$/
function engineFiles(): string[] {
    const root = CLAUDE
    const { paths, skip } = engine()
    const out: string[] = []
    const walk = (rel: string) => {
        if (skip.some(s => rel === s || rel.startsWith(s + '/')) || /(^|\/)(node_modules|__pycache__|\.git)$/.test(rel)) return
        const abs = join(root, rel)
        if (!existsSync(abs)) return
        if (statSync(abs).isDirectory()) for (const f of readdirSync(abs)) walk(`${rel}/${f}`)
        else if (TEXT.test(abs)) out.push(rel)
    }
    for (const p of paths) walk(p)
    return out
}

/** What only this project has, as the strings an engine file must not hold. */
function ownTerms(p: Project): string[] {
    const tail = (abs: string) => (abs.startsWith(HOME + '/') ? abs.slice(HOME.length + 1) : abs)
    return [tail(p.repo), tail(p.vault), p.testLock?.slotsEnv, ...p.own].filter((t): t is string => !!t && t.length > 3)
}

function leaks(staged: boolean): string[] {
    const root = CLAUDE
    let files = engineFiles()
    if (staged) {
        const r = spawnSync('git', ['-C', root, 'diff', '--cached', '--name-only', '--diff-filter=ACMR'], { encoding: 'utf8' })
        const names = new Set(r.stdout.split('\n'))
        files = files.filter(f => names.has(f))
    }
    const terms = allProjects().flatMap(p => ownTerms(p).map(t => ({ t, slug: p.slug })))
    const hits: string[] = []
    for (const f of files) {
        const lines = readFileSync(join(root, f), 'utf8').split('\n')
        lines.forEach((l, i) => {
            const hit = terms.find(x => l.includes(x.t))
            if (hit) hits.push(`${f}:${i + 1}: "${hit.t}" belongs to ${hit.slug}`)
        })
    }
    return hits
}

if (import.meta.main) {
    const [cmd, arg] = process.argv.slice(2)
    try {
        if (!cmd) console.log(JSON.stringify(project(), null, 2))
        else if (cmd === 'mode') {
            // mode [cloud|local]: where this project's gate runs; with no word, prints it
            const p = project()
            if (!arg) console.log(`${p.mode}${p.cloud ? '' : ' (no "cloud" check in project.json, so cloud mode is not available)'}`)
            else {
                if (arg !== 'cloud' && arg !== 'local') throw new Error('mode cloud | mode local')
                if (arg === 'cloud' && !p.cloud) throw new Error(`${p.slug} names no CI check: add "cloud": { "check": "<the job name of its gate workflow>" } to its project.json first`)
                const file = overlayFile(p.slug, 'project.json')
                const raw = JSON.parse(readFileSync(file, 'utf8'))
                raw.mode = arg
                writeFileSync(file, `${JSON.stringify(raw, null, 4)}\n`)
                console.log(`${p.slug}: the gate of a landing now runs ${arg === 'cloud' ? `in CI (check "${p.cloud!.check}")` : 'on this machine'}; a landing already running finishes where it started`)
            }
        } else if (cmd === 'tickets') {
            const p = project()
            if (!arg) console.log(p.tickets)
            else {
                if (arg !== 'cloud' && arg !== 'local') throw new Error('tickets cloud | tickets local')
                const why = arg === 'cloud' ? cloudBlockers(p) : []
                if (why.length) throw new Error(`${p.slug} cannot build tickets in the cloud: ${why.join('; ')}`)
                const file = overlayFile(p.slug, 'project.json')
                const raw = JSON.parse(readFileSync(file, 'utf8'))
                raw.tickets = arg
                writeFileSync(file, `${JSON.stringify(raw, null, 4)}\n`)
                console.log(`${p.slug}: tickets started from now on are built ${arg === 'cloud' ? `in the cloud (environment "${p.cloudEnvironment}")` : 'on this machine'}; a ticket already running stays where it is`)
            }
        } else if (cmd === 'list') {
            for (const p of allProjects()) console.log(`${p.slug}\t${p.repo}\t${join(p.vault, p.base)}`)
        } else if (cmd === 'check') {
            const p = arg ? allProjects().find(x => x.slug === arg) : project()
            if (!p) throw new Error(`no project "${arg}" in ${PROJECTS}`)
            const bad = check(p)
            for (const b of bad) console.log(`bad: ${b}`)
            if (bad.length) process.exit(1)
            console.log(`ok: ${p.slug} (${p.repo}, Roadmap ${join(p.vault, p.base)}, push ${p.push ? 'on' : 'off'})`)
        } else if (cmd === 'next') {
            for (const l of next(resolve(arg ?? process.cwd()))) console.log(l)
        } else if (cmd === 'sync') {
            sync(arg === '--all' ? allProjects() : [project()])
            // said here so that no session opens a file that may not exist
            const machine = join(CLAUDE, 'machine.md')
            console.log(existsSync(machine) ? `machine rules: read ${machine}` : 'machine rules: none')
        } else if (cmd === 'leaks') {
            const hits = leaks(arg === '--staged')
            for (const h of hits) console.log(h)
            if (hits.length) {
                console.log(
                    `leaks: ${hits.length} engine line(s) name one project. The engine is global: move each to that project's ` +
                        `overlay (${PROJECTS}/<slug>/project.md, "## Only here" or the section that owns it) and have the engine read the section`,
                )
                process.exit(1)
            }
            console.log('leaks: none')
        } else if (cmd === 'edit-engine') {
            console.log(
                'engine edits are allowed in this session for 12 hours. A line that names one project still goes in its overlay; ' +
                    'run `project.ts leaks` before committing',
            )
        } else throw new Error(`unknown command ${cmd}: use list, check [<slug>], next [<dir>], mode, tickets, sync [--all], leaks [--staged], edit-engine, or no command`)
    } catch (e) {
        console.error(`project: ${(e as Error).message}`)
        process.exit(1)
    }
}
