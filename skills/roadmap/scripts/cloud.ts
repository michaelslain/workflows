#!/usr/bin/env bun
// cloud: a ticket built in a cloud thread of a Claude project, while the Roadmap and the merge queue stay on
// this machine. The thread clones the repo from GitHub and cannot run tk or mq, so the roadmap session does
// those for it, from the messages the thread sends.
//
// On this machine, from the main checkout (the roadmap session):
//   cloud.ts brief T<n> --roadmap-thread <id>   write the ticket's brief (its items, the project's notes), print
//                                               its path and the prompt its thread starts with; `stale:` when the
//                                               thread would clone an older workflow than this machine's
//   cloud.ts claim T<n> --thread <id>           claim it for that thread, on a branch name of its own here
//   cloud.ts take T<n> --from <branch> --sha <sha> --report-file <f> [--priority]
//                                               fetch what the thread pushed onto the claimed branch and queue it
//   cloud.ts try T<n> --from <branch>           the same fetch into a worktree with its packages installed, to
//                                               open the change here before it lands
//   cloud.ts clean T<n>                         once it landed: delete the branch its thread pushed from origin, only
//                                               while that is still the commit `take` read
// In the cloud thread, from its clone (needs no project config):
//   cloud.ts ui --brief <the brief> --read "<the design files it read whole>" [--uses "<the app's components it is
//               built from>"] [--drawn "<why>"]
//                                               why its UI is not ready to be shown: a design file its session never
//                                               read, a box it draws itself, or a failing design check
//   cloud.ts waits T<n> --brief <the brief> --for "<what they do>" [the flags of ui] [--looked "<what the frames showed>"]
//               [--shows "<the stories or the page they look at>"] [--judge "<what only they can judge>"]
//               [--link "<url> <words>"]... [--question | --design]
//                                               the message that says the user is asked now, for the roadmap thread. It
//                                               refuses what is not ready to be shown, or not pushed, so it comes
//                                               before the post
//   cloud.ts report T<n> --brief <the brief> [the flags of ui] [--not-done "2 3"] [--dropped "5: <their words>"]
//               --review "<who read the last fixes>" [--unread-ok "<why what nobody read is harmless>"]
//               --verified "<what was tried and what it showed>; not run here: <test files, or none>"
//               [--findings <faults the reviews found and you fixed>]
//                                           the message that says the ticket is built, for the roadmap thread;
//                                               refuses UI that `ui` refuses, a last fix no reviewer read, tests not run
//                                               here that it does not name, and tests that left processes running
//   cloud.ts stage T<n> <stage>                 a stage starts now: kept in the clone, sent with `report`
//   cloud.ts chrome                             put a launcher for the container's Chromium where tools look for
//                                               Chrome, and print its path for CHROME
import { spawnSync } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { homedir, platform } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { notesFor } from './idea.ts'
import { isTicketId, overlayFile, project, type Project } from './project.ts'
import { runningIn, show } from './strays.ts'
import { forBrief } from './verify.ts'
import { changesMarkup, drawnBoxes, lookProblem, uiFiles, unread } from './uiChange.ts'

type Ran = { ok: boolean; out: string; err: string }
type Card = { ticket: string; title: string; status: string; items?: string; why?: string; mode?: string; branch?: string; session?: string; local?: string; model?: string }

const sh = (cmd: string, args: string[], cwd: string): Ran => {
    const r = spawnSync(cmd, args, { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
    return { ok: r.status === 0, out: (r.stdout ?? '').trim(), err: (r.stderr ?? '').trim() }
}
const fail = (msg: string): never => {
    throw new Error(msg)
}

/** The checkout this machine publishes the workflow from (update-workflows/scripts/sync.sh); cloud threads clone what it pushed. */
const SHARED = join(homedir(), 'Documents/dev/workflows')

/** The files a cloud thread runs or reads that this machine changed and has not published. Empty on a machine that
 *  installs the shared workflow instead of writing it. */
export function unpublished(claude: string, shared: string): string[] {
    if (!existsSync(join(claude, 'skills/update-workflows')) || !existsSync(join(shared, '.git'))) return []
    const dirs = ['skills/ticket', 'skills/roadmap', 'skills/design-system', 'agents']
    // `*.new` is a script being edited beside the live one; sync.sh leaves out the same names
    const skip = ['*.bak-*', '*.new', '__pycache__', '*.pyc', 'node_modules', '.DS_Store'].flatMap(x => ['-x', x])
    const lines = dirs.flatMap(d => sh('diff', ['-rq', ...skip, join(claude, d), join(shared, d)], shared).out.split('\n'))
    const differ = lines.map(l => l.match(/^Files (.+) and .+ differ$/)?.[1] ?? l.replace(/^Only in (.+): (.+)$/, '$1/$2')).filter(Boolean)
    // copied there and not pushed yet is not published either
    const unpushed = sh('git', ['diff', '--name-only', 'origin/main', '--', ...dirs], shared).out.split('\n').filter(Boolean)
    return [...new Set([...differ.map(f => f.replace(`${claude}/`, '').replace(`${shared}/`, '')), ...unpushed])]
}

/** The claim of a ticket built in cloud thread `id` (state.ts isCloud reads it back). */
export const claimOf = (id: string): string => (/^cmsg_\w+$/.test(id) ? `cloud [${id}]` : fail(`"${id}" is not a thread id (cmsg_…)`))

/** The branch a cloud ticket has on this machine: its number and the first words of its title. */
export const slugOf = (ticket: string, title: string): string =>
    [ticket.toLowerCase(), ...title.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean).slice(0, 3)].join('-')

/** A branch name that is safe to fetch and is not main itself. */
export function remoteBranch(name: string | undefined): string {
    if (!name || !/^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(name) || name.includes('..') || /^(main|master|HEAD)$/.test(name))
        return fail(`--from "${name ?? ''}" is not a ticket's branch`)
    return name
}

/** The items still open on a card, as its lines. */
export const openItems = (items = ''): string[] => items.split('\n').filter(l => /^\s*- \[[ /]\] /.test(l))

export function briefOf(p: Project, t: Card, notes: string, coordinated: string, main: string, roadmapThread: string, more: { title: string; text: string }[] = [], usualMinutes?: number): string {
    return [
        `# ${t.ticket}: ${t.title}`,
        '',
        `Private: this file holds the user's own words and notes. None of it goes into the repo, a commit message, a branch name or a pull request.`,
        '',
        '## What to build',
        '',
        'Every item below, on one branch. Each names where it came from.',
        '',
        ...openItems(t.items),
        '',
        ...(t.why ? [`Why it ranks here: ${t.why}`, ''] : []),
        ...(t.mode && t.mode !== 'default' ? [`Size: ${t.mode} (expect a plan of several steps)`, ''] : []),
        '## Where it reports',
        '',
        `Roadmap thread: ${roadmapThread}`,
        `Main when this was written: ${main}`,
        ...(usualMinutes ? [`Usual time: ${usualMinutes} minutes from start to built`] : []),
        '',
        '## The project',
        '',
        `- Name: ${p.name}; ticket ids start with ${p.prefix}`,
        ...(p.design
            ? [`- UI files: ${p.design.ui.join(', ')}`, `- Read whole before the first UI edit: ${p.design.read.map(f => thereOf(f, p.repo)).join(', ')}`, `- Design check: ${thereOf(p.design.check ?? 'none', p.repo)}`, '', 'A ticket that draws, changes or mocks up anything on screen reads those files before its first mockup, and shows a thing with the component the app already shows it with.']
            : ['- No design files']),
        '',
        'The paths in the notes below are on the machine the Roadmap lives on. A path under the repo is the same',
        'path in this clone; nothing else named there exists here.',
        '',
        '# The project notes',
        '',
        notes.replace(/^# /gm, '## ').trim(),
        '',
        '# How its tickets are shown and tried',
        '',
        coordinated.replace(/^# /gm, '## ').trim(),
        '',
        ...more.flatMap(m => [`# ${m.title}`, '', m.text.replace(/^# /gm, '## ').trim(), '']),
    ].join('\n')
}

/** A path of this machine as a cloud thread finds it: in its clone, or in the clone of the workflow's repo. */
export const thereOf = (text: string, repo: string): string =>
    text.replaceAll(`${repo}/`, '').replaceAll(`${homedir()}/.claude/skills/`, '/tmp/workflows/skills/').replaceAll('~/.claude/skills/', '/tmp/workflows/skills/')

/** The project's design facts, read back from a brief. Null when the project has no design files. */
export function designIn(brief: string): { ui: string[]; read: string[]; check: string | null } | null {
    const line = (label: string) => brief.match(new RegExp(`^- ${label}: (.+)$`, 'm'))?.[1]
    const [ui, read, check] = [line('UI files'), line('Read whole before the first UI edit'), line('Design check')]
    return ui && read ? { ui: ui.split(', '), read: read.split(', '), check: !check || check === 'none' ? null : check } : null
}

/** The other files of the project's notes that `text` names, which a cloud thread could not open. */
export function named(text: string, slug: string): string[] {
    const found = [...text.matchAll(new RegExp(`roadmap-projects/${slug}/([\\w.-]+\\.md)`, 'g'))].map(m => m[1])
    return [...new Set(found)].filter(f => f !== 'project.md' && f !== 'coordinated.md')
}

/** Text of this machine with each file the brief carries named by where it is in the brief: its path does not exist there. */
export const withinBrief = (text: string, slug: string, files: string[]): string =>
    files.reduce((t, f) => t.replaceAll(new RegExp(`(?:~|${homedir()})/\\.claude/roadmap-projects/${slug}/${f.replaceAll('.', '\\.')}`, 'g'), () => `${f} (whole in this brief, under "# ${f}")`), text)

/** Files on this machine an item points at, which have to be sent along. */
export const localFiles = (items: string): string[] => [...new Set([...items.matchAll(/`((?:~|\/Users|\/home)\/[^`]+)`/g)].map(m => m[1]))]

/** What a cloud thread is started with. It reads the newest skills from their public repo, since the copy its
 *  environment installed can be days old. `<path>` is filled in with where the brief can be read there. */
export const promptOf = (ticket: string): string =>
    `First: git clone -q --depth 1 https://github.com/michaelslain/workflows /tmp/workflows. ` +
    `Read /tmp/workflows/skills/ticket/SKILL.md and follow it for ${ticket}, as reference/cloud.md there says; a path under ~/.claude/skills/ is read and run under /tmp/workflows/skills/. ` +
    `Its brief is <path>. ` +
    `Messages for this ticket: <every id you attach>. Any other message that arrives with this one belongs to other work.`

/** The `## Roadmap` items of the plans in a checkout: what the ticket noticed and did not build. */
export function followUps(dir: string): string[] {
    const plans = join(dir, '.claude/plans')
    if (!existsSync(plans)) return []
    return readdirSync(plans)
        .filter(f => f.endsWith('.md'))
        .flatMap(f => (readFileSync(join(plans, f), 'utf8').split(/\n## /).find(s => s.startsWith('Roadmap')) ?? '').split('\n').slice(1).filter(l => l.startsWith('- ')))
}

const args = process.argv.slice(2)
const flag = (k: string) => {
    const i = args.indexOf(`--${k}`)
    return i >= 0 ? args[i + 1] : undefined
}
const need = (k: string) => flag(k) ?? fail(`--${k} is required`)

/** The design files a session did not name among those it says it read. */
export const unnamed = (read: string[], said: string): string[] => {
    const names = said.split(/[,\s]+/)
    return read.filter(f => !names.includes(f))
}

/** This session's own transcript, or '' when the machine keeps none. Another session's, such as one a test run left, says nothing
 *  about this one. A program the session started can carry its id, so the folder counts too: it is named after where the session
 *  started, which is `cwd` or a folder above it. */
export const ownTranscript = (projects: string, id: string | undefined, cwd: string): string => {
    if (!id) return ''
    for (let dir = cwd; ; dir = dirname(dir)) {
        const file = join(projects, dir.replace(/[^A-Za-z0-9]/g, '-'), `${id}.jsonl`)
        if (existsSync(file)) return readFileSync(file, 'utf8')
        if (dir === dirname(dir)) return ''
    }
}

/** Whether this clone's branch changes anything the app draws, set by uiProblem. */
let isDrawn = false

/** Why the UI in this clone is not ready to be shown or reported, or null. */
function uiProblem(): string | null {
    const file = need('brief')
    if (!existsSync(file)) fail(`no brief at ${file}: give the path the starting prompt named`)
    const design = designIn(readFileSync(file, 'utf8'))
    if (!design) return null
    const cwd = process.cwd()
    const git = (...a: string[]) => sh('git', a, cwd).out
    if (!sh('git', ['fetch', '-q', 'origin', 'main'], cwd).ok) fail('cannot fetch main from origin')
    const base = git('merge-base', 'FETCH_HEAD', 'HEAD')
    // a mockup is a story, so a branch that holds only stories is UI too
    const globs = design.ui.map(g => new Bun.Glob(g))
    const stories = `${git('diff', '--name-only', base)}\n${git('ls-files', '--others', '--exclude-standard')}`.split('\n').filter(f => /\.stories\.tsx$/.test(f) && globs.some(g => g.match(f)))
    const ui = uiFiles(git, base, design.ui)
    const drawnIn = ui.filter(f => !f.endsWith('.tsx') || changesMarkup(git, base, f) || !git('ls-files', '--', f))
    const all = [...drawnIn, ...stories]
    isDrawn = all.length > 0
    if (!isDrawn) return null
    const transcript = ownTranscript(join(homedir(), '.claude/projects'), process.env.CLAUDE_CODE_SESSION_ID, cwd)
    const paths = design.read.map(f => (f.startsWith('/') ? f : join(cwd, f)))
    const gone = paths.filter(f => !existsSync(f))
    if (gone.length) fail(`${gone.join(' and ')} cannot be opened here: correct the path in the brief`)
    const missed = transcript ? unread(paths, transcript) : unnamed(design.read, flag('read') ?? '')
    // a cloud container keeps no transcript, so there the session says what it read
    if (missed.length && !transcript) return `this branch changes UI (${all[0]}${all.length > 1 ? ` and ${all.length - 1} more` : ''}). Read each of these whole, bring the UI in line with them, then name every one: --read "${design.read.join(', ')}"`
    if (missed.length) return `this branch changes UI (${all[0]}${all.length > 1 ? ` and ${all.length - 1} more` : ''}) and this session has not read ${missed.join(' or ')}. Read each whole, bring the UI in line with it, then run this again`
    const drawn = drawnBoxes(git, base, ui)
    if (drawn.length && !flag('drawn')) return `it draws its own boxes or fills (${drawn.length}) instead of using the design system's components:\n  ${drawn.slice(0, 8).join('\n  ')}\nCompose the component that draws it, or add --drawn "<the rule and why no component draws it>"`
    if (!drawnIn.length) return null
    if (!flag('uses')) return `this branch changes UI (${drawnIn.length} files). Compare every editor, dialog, menu, button, field and label it adds or changes with the one the app already uses for the same thing, replace any lookalike, then add --uses "<the app's components it is built from>", or --uses "no new parts"`
    if (!design.check) return null
    const r = sh('sh', ['-c', design.check], cwd)
    return r.ok ? null : `the design check fails (${design.check}):\n${`${r.out}\n${r.err}`.trim().slice(-2000)}`
}

/** The message that a post needs the user. Its first line and the words before each colon are what the roadmap thread reads. */
export function waitsMessage(ticket: string, m: { what: string; kind?: string; looked?: string; judge?: string; from?: string; shows?: string; links: string[] }): string {
    const line = (k: string, v?: string) => (v ? [`${k}: ${v.replace(/\s+/g, ' ').trim()}`] : [])
    return [`cloud ${ticket}: waits`, ...line('for', m.what), ...line('kind', m.kind), ...line('looked', m.looked), ...line('judge', m.judge), ...line('from', m.from), ...line('shows', m.shows), ...m.links.flatMap(l => line('link', l))].join('\n')
}

/** Why the roadmap thread cannot open this branch on the user's computer yet, or null. It fetches the branch from GitHub
 *  the moment the user is asked, so what they are asked about has to be there by then. */
export function notOnGitHub(cwd: string): string | null {
    const git = (...a: string[]) => sh('git', a, cwd)
    const branch = git('branch', '--show-current').out
    if (!branch || branch === 'main') return 'the ticket is not on a branch of its own'
    if (git('status', '--porcelain', '-uno').out) return 'there are uncommitted changes, and the user would be shown the branch without them: commit them, push, then run this again'
    const there = git('ls-remote', 'origin', `refs/heads/${branch}`).out.split(/\s/)[0]
    return there === git('rev-parse', 'HEAD').out ? null : `GitHub has ${there ? `an older ${branch}` : `no branch ${branch}`}, so nothing can be opened for the user: git push -u origin ${branch}, then run this again`
}

function waits(ticket: string): string {
    const kind = args.includes('--question') ? 'question' : args.includes('--design') ? 'design' : undefined
    const [what, looked, judge, shows] = [need('for'), flag('looked'), flag('judge'), flag('shows')]
    const away = notOnGitHub(process.cwd())
    if (kind !== 'question') {
        const bad = uiProblem()
        if (bad) fail(bad)
        if (!isDrawn && !judge) fail('this branch changes nothing they can judge by looking. Whether it works is yours to check and to finish without them. If they reported this fault themselves, or only they can judge it, add --judge "<what they judge>"')
        const look = lookProblem(looked, isDrawn, kind === 'design')
        if (look) fail(look)
        if (away) fail(away)
        if (isDrawn && (!shows || shows.startsWith('--'))) fail('say what they look at, to have it opened on their computer: --shows "<the story ids, from the story index>", or the page and how to reach it')
    }
    const links = args.flatMap((a, i) => (a === '--link' && args[i + 1] ? [args[i + 1]] : []))
    const local = links.find(l => /^https?:\/\/(localhost|127\.)/.test(l))
    if (local) fail(`${local.split(' ')[0]} opens only in this container: leave it out`)
    return waitsMessage(ticket, { what, kind, looked, judge, shows, from: away ? undefined : sh('git', ['branch', '--show-current'], process.cwd()).out, links })
}

/** Why what `--review` says keeps the branch from being reported, or null. The landing sends a branch back when a last
 *  fix to saved data or access went unread, which costs a round trip, so it is asked here first. */
export function reviewProblem(review: string | undefined, unreadOk: string | undefined): string | null {
    if (!review || review.startsWith('--')) return 'say who read the last fixes: --review "every fix read by a reviewer", or --review "last fixes not read: <files, and what they change>"'
    if (!/\b(not|never)( \w+)? read\b|\bunread\b|\bonly I\b|\bexcept\b/i.test(review)) return null
    if (unreadOk && !unreadOk.startsWith('--')) return null
    return '--review names something no reviewer read. When it changes what is saved, moved or deleted, or who may read or write it, have one reviewer read that diff, then report again. When it changes none of those, add --unread-ok "<why>"'
}

/** Why what `--verified` says about tests that did not run in the container keeps the branch from being reported, or
 *  null. The landing machine runs the named files first; "macOS not run" names none, and a full gate or a push finds them. */
export function notRunProblem(verified: string | undefined): string | null {
    const said = verified?.match(/not run here:\s*([\s\S]+)$/i)?.[1] ?? ''
    if (/^none\s*([.;]|$)/i.test(said) || /[\w@./-]*(test|spec)[\w./-]*\.\w+/i.test(said)) return null
    return 'end --verified with "not run here: <test files>": each test file that checks something this branch changes and skips itself here, or is in a slow suite the landing\'s gate leaves to the push, also one the branch did not edit. The user\'s computer runs those before the landing. No such file: "not run here: none"'
}

const STAGES = ['start', 'checks', 'brainstorm', 'plan', 'build', 'review', 'repeat', 'finish']
/** Where a cloud thread's clone keeps when each stage started, as the run file's own lines. */
const stageFile = (dir: string) => join(dir, '.claude/stages.txt')
function noteStage(stage: string): string {
    if (!STAGES.includes(stage)) fail(`stage is one of ${STAGES.join(', ')}`)
    mkdirSync(join(process.cwd(), '.claude'), { recursive: true })
    appendFileSync(stageFile(process.cwd()), `stage: ${Math.floor(Date.now() / 1000)} ${stage}\n`)
    return `stage: ${stage}`
}
/** The stage lines of a clone as one line of its report, or none. */
export const stagesLine = (text: string): string[] => {
    const marks = [...text.matchAll(/^stage: (\d+ \w+)$/gm)].map(m => m[1])
    return marks.length ? [`Stages:   ${marks.join(', ')}`] : []
}
/** The stage lines a report carries, as the run file on this machine holds them. */
export const stagesOf = (report: string): string[] =>
    (report.match(/^\s*Stages:(.*)$/m)?.[1] ?? '').split(',').map(s => s.trim()).filter(s => /^\d{10} [a-z]+$/.test(s)).map(s => `stage: ${s}`)

/** The temp folder reference/cloud.md has the tests use. */
const TEST_TEMP = '/tmp/t-real'

function report(ticket: string): string {
    const git = (...a: string[]) => sh('git', a, process.cwd())
    const dirty = git('status', '--porcelain', '-uno')
    if (!dirty.ok) fail(`git status failed: ${dirty.err}`)
    if (dirty.out) fail('there are uncommitted changes: commit them first')
    const branch = git('branch', '--show-current').out || fail('HEAD is detached')
    if (branch === 'main') fail('this is main: the ticket is built on its own branch')
    const head = git('rev-parse', 'HEAD').out
    const pushed = git('ls-remote', 'origin', `refs/heads/${branch}`).out.split(/\s/)[0]
    if (pushed !== head) fail(`origin has ${pushed ? pushed.slice(0, 10) : 'no such branch'}, not ${head.slice(0, 10)}: push ${branch} first`)
    if (!git('fetch', '-q', 'origin', 'main').ok) fail('cannot fetch main from origin')
    const ahead = git('rev-list', '--count', 'FETCH_HEAD..HEAD').out
    if (ahead === '0') fail('the branch holds nothing main lacks')
    const ui = uiProblem()
    if (ui) fail(ui)
    const [review, unreadOk] = [flag('review'), flag('unread-ok')]
    const unreviewed = reviewProblem(review, unreadOk)
    if (unreviewed) fail(unreviewed)
    const notRun = notRunProblem(flag('verified'))
    if (notRun) fail(notRun)
    // on the user's computer, where the landing's tests run, what a test never stops runs on for weeks
    const left = runningIn(TEST_TEMP)
    if (left.length) fail(`the tests left ${left.length} processes running: ${left.slice(0, 5).map(show).join(' | ')}. A test this branch adds or changes: make it stop what it starts, also when it fails. Another test: write it as a follow-up. Then kill ${left.map(p => p.pid).join(' ')} and report again`)
    const dry = git('merge-tree', '--write-tree', '--name-only', 'FETCH_HEAD', 'HEAD')
    const files = dry.out.split('\n\n')[0].split('\n').slice(1).filter(Boolean)
    const [notDone, dropped] = [flag('not-done'), flag('dropped')]
    const todo = followUps(process.cwd())
    return [
        `cloud ${ticket}: built`,
        `from: ${branch}`,
        `sha: ${head}`,
        `Merge:    ${dry.ok ? 'clean against main' : `conflicts with main in ${files.join(', ')}`} (${ahead} commits ahead)`,
        `Ticket:   ${[ticket, notDone ? `items ${notDone} not done` : 'all items done', dropped && `item ${dropped.replace(/^(\d+):\s*/, '$1 dropped by the user: "')}"`].filter(Boolean).join(', ')}`,
        `Review:   ${review}${unreadOk ? ` (harmless unread: ${unreadOk})` : ''}`,
        `Verified: ${flag('verified')}`,
        ...(flag('findings') ? [`Findings: ${flag('findings')}`] : []),
        ...stagesLine(existsSync(stageFile(process.cwd())) ? readFileSync(stageFile(process.cwd()), 'utf8') : ''),
        `Roadmap:${todo.length ? todo.join('\n          ') : 'none'}`,
    ].join('\n')
}

/** A container runs as root, where Chromium starts only without its sandbox, which most tools never ask for. Some
 *  look only in the Mac's app folder, so the launcher is there too. */
function chrome(): string {
    const real = '/opt/pw-browsers/chromium'
    if (platform() !== 'linux' || process.env.CLAUDE_CODE_REMOTE !== 'true') fail('chrome is for a cloud thread\'s container')
    if (!existsSync(real)) fail(`no Chromium at ${real}`)
    const at = ['/usr/local/bin/cloud-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome']
    for (const f of at) {
        mkdirSync(dirname(f), { recursive: true })
        writeFileSync(f, `#!/bin/sh\nexec ${real} --no-sandbox "$@"\n`, { mode: 0o755 })
    }
    return at[0]
}

/** Everything below runs on this machine, in the main checkout of the project. */
async function onMachine(cmd: string, ticket: string): Promise<void> {
    const p = project()
    const here = (script: string, ...a: string[]) => sh('bun', [join(import.meta.dir, script), ...a], p.repo)
    const must = (script: string, ...a: string[]) => {
        const r = here(script, ...a)
        if (!r.ok) fail(`${script} ${a[0]}: ${r.err || r.out}`)
        return r.out
    }
    const git = (...a: string[]) => sh('git', a, p.repo)
    const card = JSON.parse(must('tk.ts', 'show', ticket, '--json')) as Card
    const cloud = /^cloud \[cmsg_\w+\]$/.test(card.session ?? '')

    if (card.local && (cmd === 'brief' || cmd === 'claim')) fail(`${ticket} is built on this machine (${card.local}): start it with the usual prompt, or tk local ${ticket} --off when that is wrong`)
    if (cmd === 'brief') {
        const thread = need('roadmap-thread')
        claimOf(thread)
        const lost = card.status === 'in progress' && cloud
        if (card.status !== 'queued' && !lost) fail(`${ticket} is ${card.status}: a brief is for a ticket about to start`)
        if (!openItems(card.items).length) fail(`${ticket} has no open item`)
        if (!git('fetch', '-q', 'origin', 'main').ok) fail('cannot fetch main from origin')
        const behind = Number(git('rev-list', '--count', 'FETCH_HEAD..main').out)
        const file = join(p.repo, '.claude/coord/cloud', `${ticket}.md`)
        mkdirSync(join(p.repo, '.claude/coord/cloud'), { recursive: true })
        const read = (f: string) => (existsSync(f) ? readFileSync(f, 'utf8') : 'none')
        const [notes, coordinated] = [read(p.notes), read(overlayFile(p.slug, 'coordinated.md'))]
        const carried = [...new Set([...(p.docs ?? []).map(f => basename(f)), ...named(notes + coordinated, p.slug)])]
        const here = (text: string) => withinBrief(text, p.slug, carried)
        const ideas = notesFor(p, openItems(card.items).join('\n'))
        if (ideas.problems.length) fail(`${ideas.problems.join('; ')}: a ticket of an idea starts once its note is approved`)
        const more = [
            ...ideas.notes.map(i => ({ title: `The idea this ticket is part of: ${i.name}`, text: i.text })),
            ...carried.map(f => ({ title: f, text: here(read(overlayFile(p.slug, f))) })),
            ...forBrief(p.slug),
        ]
        // the index of what earlier sessions in this checkout saved: one line each
        const memory = join(homedir(), '.claude/projects', p.repo.replace(/[^A-Za-z0-9]/g, '-'), 'memory/MEMORY.md')
        if (existsSync(memory)) more.push({ title: 'What earlier sessions learned (one line each; the files behind the links are not here)', text: read(memory) })
        // loaded here only: state.ts reads the project's config, which a cloud thread has none of
        const { bucket, readTickets, typicalTimes } = await import('./state.ts')
        const usual = typicalTimes(readTickets()?.[2]?.tickets ?? [])[bucket(card.mode)]?.ms
        writeFileSync(file, briefOf(p, card, here(notes), here(coordinated), git('rev-parse', '--short', 'FETCH_HEAD').out, thread, more, usual && Math.round(usual / 60_000)))
        console.log(`brief:  ${file}`)
        console.log(`prompt: ${promptOf(ticket)}`)
        for (const f of localFiles(openItems(card.items).join('\n'))) console.log(`send:   ${f}, which an item names, with the brief`)
        const stale = unpublished(join(homedir(), '.claude'), SHARED)
        if (stale.length) console.log(`stale:  the workflow cloud threads clone lacks this machine's newest ${stale.slice(0, 5).join(', ')}${stale.length > 5 ? ` and ${stale.length - 5} more` : ''}: have it published before this ticket's thread starts`)
        if (behind) console.log(`note:   GitHub's main is ${behind} commit(s) behind this machine's, and the ticket builds from GitHub's: ${p.push ? 'push main first when it needs them' : 'this project pushes main only on the user\'s word, so hand it out only when it does not need them'}`)
        return
    }
    if (cmd === 'claim') {
        const session = claimOf(need('thread'))
        const again = card.status === 'in progress' && cloud
        let slug = again ? card.branch! : slugOf(ticket, card.title)
        if (!again) for (let n = 2; git('show-ref', '--verify', '--quiet', `refs/heads/${slug}`).ok; n++) slug = `${slugOf(ticket, card.title)}-${n}`
        console.log(must('tk.ts', 'start', ticket, '--branch', slug, '--session', session, ...(again ? ['--takeover'] : [])))
        console.log(must('mq.ts', 'ticket', slug, ticket).split('\n')[0])
        console.log(must('tk.ts', 'thread', ticket, need('thread')))
        return
    }

    const taken = join(p.repo, '.claude/coord/cloud', `${ticket}.json`)
    if (cmd === 'clean') {
        if (card.status !== 'landed') fail(`${ticket} is ${card.status}: its branch on origin goes once it landed`)
        if (!existsSync(taken)) fail(`no branch was taken for ${ticket}`)
        const { from, tip } = JSON.parse(readFileSync(taken, 'utf8')) as { from: string; tip: string }
        const ref = `refs/heads/${remoteBranch(from)}`
        const now = git('ls-remote', 'origin', ref)
        if (!now.ok) fail(`cannot read origin: ${now.err}`)
        const at = now.out.split(/\s/)[0]
        if (!at) return console.log(`clean:  ${from} is already gone from origin`)
        if (at !== tip) fail(`${from} on origin moved to ${at.slice(0, 10)} after ${tip.slice(0, 10)} was taken: look at what it holds first`)
        // the lease refuses when it moved since that read
        const gone = git('push', '-q', `--force-with-lease=${ref}:${tip}`, 'origin', `:${ref}`)
        if (!gone.ok) fail(`cannot delete ${from} from origin: ${gone.err.split('\n').pop()}`)
        return console.log(`clean:  deleted ${from} from origin (${tip.slice(0, 10)}, landed)`)
    }

    // take and try: what the thread pushed, onto the branch claimed here
    if (card.status !== 'in progress' || !card.branch || !cloud) fail(`${ticket} is ${card.status}${cloud ? '' : ' and not claimed by a cloud thread'}`)
    const local = card.branch!
    const from = remoteBranch(flag('from'))
    const got = git('fetch', '-q', 'origin', `+refs/heads/${from}:refs/remotes/origin/${from}`)
    if (!got.ok) fail(`cannot fetch ${from} from origin: ${got.err.split('\n').pop()}`)
    const tip = git('rev-parse', `refs/remotes/origin/${from}`).out
    const said = flag('sha')
    if (cmd === 'take' && !(said && said.length >= 7 && tip.startsWith(said))) fail(`origin's ${from} is at ${tip.slice(0, 10)}, not the reported ${said?.slice(0, 10) ?? '(no --sha)'}: ask its thread which one is right`)
    if (git('rev-list', '--count', `main..${tip}`).out === '0') fail(`${from} holds nothing main lacks`)
    const has = git('show-ref', '--verify', '--quiet', `refs/heads/${local}`).ok
    if (has && !git('merge-base', '--is-ancestor', `refs/heads/${local}`, tip).ok) fail(`${local} here has commits ${from} lacks: compare them by hand (git log ${tip.slice(0, 10)}..${local})`)
    const wt = (git('worktree', 'list', '--porcelain').out.split('\n\n').find(b => b.split('\n').includes(`branch refs/heads/${local}`)) ?? '').match(/^worktree (.+)$/m)?.[1]
    if (wt) {
        const ff = sh('git', ['merge', '-q', '--ff-only', tip], wt)
        if (!ff.ok) fail(`cannot bring ${wt} up to ${tip.slice(0, 10)}: ${ff.err || ff.out}`)
    } else if (cmd === 'try') {
        // mk-worktree makes the branch itself; one left by an earlier take holds nothing `tip` lacks
        if (has && !git('branch', '-D', local).ok) fail(`cannot remake branch ${local}`)
        const made = sh(join(import.meta.dir, 'mk-worktree'), [local, tip], p.repo)
        if (!made.ok) fail(`mk-worktree: ${made.err || made.out}`)
    } else if (!git('branch', '-f', '--no-track', local, tip).ok) fail(`cannot move ${local} to ${tip.slice(0, 10)}`)

    if (cmd === 'try') {
        console.log(`try:    ${wt ?? join(p.repo, '.claude/worktrees', local)} holds ${ticket} at ${tip.slice(0, 10)}`)
        return
    }
    const text = readFileSync(need('report-file'), 'utf8').trim()
    const file = join(p.repo, '.claude/coord', `report-${local}.md`)
    writeFileSync(file, `Branch:   ${local} (from ${from} on origin)\nWorktree: ${wt ?? 'none here: it was built in the cloud'}\n${text}\nCleanup:  ${wt ? `worktree dir ${wt}` : 'nothing here'}\n`)
    mkdirSync(join(p.repo, '.claude/coord/cloud'), { recursive: true })
    writeFileSync(taken, `${JSON.stringify({ from, tip })}\n`)
    // one line for each report: more than one is a ticket that was sent back. For comparing models and sizes
    const findings = Number(text.match(/^Findings:\s*(\d+)/m)?.[1] ?? NaN)
    appendFileSync(join(p.repo, '.claude/coord/cloud/built.jsonl'), `${JSON.stringify({ at: Date.now(), ticket, model: card.model ?? null, tip, findings: Number.isNaN(findings) ? null : findings })}\n`)
    // its stage times go where retro.ts reads a local ticket's, then `queued`, so the wait to land is no stage's work
    const runFile = join(p.repo, '.claude/bust', `${local}.md`)
    const had = existsSync(runFile) ? readFileSync(runFile, 'utf8') : ''
    const stages = stagesOf(text).filter(l => !had.split('\n').includes(l))
    if (stages.length) {
        mkdirSync(dirname(runFile), { recursive: true })
        appendFileSync(runFile, `${had && !had.endsWith('\n') ? '\n' : ''}${[...stages, `stage: ${Math.floor(Date.now() / 1000)} queued`].join('\n')}\n`)
    }
    must('tk.ts', 'built', ticket)
    console.log(must('mq.ts', 'add', '--branch', local, '--worktree', wt ?? 'none (built in the cloud)', '--from', `the coordinator, for ${ticket} in a cloud thread`, '--report-file', file, ...(args.includes('--priority') ? ['--priority'] : [])))
}

if (import.meta.main) {
    const [cmd, ticket] = args
    try {
        if (!['brief', 'claim', 'take', 'try', 'clean', 'ui', 'waits', 'report', 'stage', 'chrome'].includes(cmd ?? '')) fail('commands: brief, claim, take, try, clean (on this machine), ui, waits, report, stage, chrome (in the cloud thread)')
        if (cmd === 'chrome') console.log(chrome())
        else if (cmd === 'ui') {
            const why = uiProblem()
            if (why) fail(why)
            console.log('ui: ready to be shown')
        }
        else if (!isTicketId(ticket ?? '')) fail(`"${ticket ?? ''}" is not a ticket id`)
        else if (cmd === 'waits') console.log(waits(ticket!))
        else if (cmd === 'report') console.log(report(ticket!))
        else if (cmd === 'stage') console.log(noteStage(args[2] ?? ''))
        else await onMachine(cmd!, ticket!)
    } catch (e) {
        console.error(`cloud: ${(e as Error).message}`)
        process.exit(1)
    }
}
