#!/usr/bin/env bun
// dash: a live terminal dashboard of a project's Roadmap, the merge queue and every ticket session.
// Run it in its own terminal split; it redraws every few seconds until ctrl+c.
//
//   bun ~/.claude/skills/roadmap/scripts/dash.ts --project <slug>    live, redraws in place
//   bun ~/.claude/skills/roadmap/scripts/dash.ts --once              print one frame and exit
// Without --project the project comes from the cwd (project.ts).
//
// Sources, all read-only: `tk list --json` (tickets), `mq status --json` (queue, merge and push
// estimates), `claude agents --json` (which sessions are live), and each run's
// `.claude/bust/<branch>.md` (`execute-finished:` = built, waiting to be queued; `eta:` = the
// session's own estimate of when it is built, used first). Without one, a ticket still building has the median claim-to-land time of landed tickets in its mode as its expected
// length; with fewer than three such tickets it shows no estimate rather than a guess.
import { spawnSync } from 'node:child_process'
import { refreshAway } from './away.ts'
import { busy, draw as drawTree, tree } from './tree.ts'
import { efficiencyNow, readReadings } from '../../coordinated-roadmap/scripts/usage.ts'
import {
    PROJECT, REPO, allDone, askLinks, landedPerHour, linksFor, pausedUntil, progressOf, queueSlots, readAgents, readMachine, readMq, readTickets, roadmapSessionId, sid, splitQueued, typicalTimes, waitsOn,
    type Agent, type Mq, type Ticket, type Typical,
} from './state.ts'

const ONCE = process.argv.includes('--once')
const TICK_MS = 3000
const SLOW_MS = 15000 // tk spawns the Bismuth CLI, so tickets refresh less often

// ---- formatting
const tty = process.stdout.isTTY
const paint = (code: string) => (s: string) => (tty ? `\x1b[${code}m${s}\x1b[0m` : s)
const bold = paint('1')
const dim = paint('2')
const green = paint('32')
const yellow = paint('33')
const red = paint('31')
const cyan = paint('36')

function dur(ms: number): string {
    const m = Math.max(0, Math.round(ms / 60000))
    if (m < 60) return `${m}m`
    return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`
}
const clock = (t: number) => new Date(t).toTimeString().slice(0, 5)
const visible = (s: string) => s.replace(/\x1b\[[0-9;]*m/g, '')
const pad = (s: string, w: number) => s + ' '.repeat(Math.max(0, w - visible(s).length))
// a line wider than the pane loses its colour and is cut, so nothing ever wraps
const fit = (s: string, w: number) => (visible(s).length <= w ? s : visible(s).slice(0, w - 1) + '…')
const sessionState = (a?: Agent) =>
    !a ? red('session closed') : a.status === 'busy' ? green('working') : dim('idle')

// ---- one frame
function frame(cols: Ticket[][] | null, mq: Mq | null, agents: Agent[], typical: Typical): string {
    const now = Date.now()
    const width = Math.max(40, process.stdout.columns || 80)
    const out: string[] = []
    const label = (s: string) => bold(pad(s, 13))
    out.push(`${bold(`${PROJECT.name.toLowerCase()} roadmap`)}   ${dim(clock(now))}`, '')

    // tickets
    const [queued = [], running = [], landed = []] = cols ?? []
    const per = cols && efficiencyNow(landed.flatMap(t => (t.landedAt ? [Date.parse(t.landedAt)] : [])), readReadings(), now)
    const rate = cols && !per ? landedPerHour(landed, now) : null
    if (per) out[0] += dim(`   ${per.perPoint} tickets per 1% of usage${per.before === null ? '' : `, ${per.before} a week ago`}`)
    else if (rate !== null) out[0] += dim(`   ${rate} landed an hour`)
    if (!cols) out.push(label('tickets') + red("can't read the Roadmap"))
    else {
        const { asks, backBurner, waiting, ready } = splitQueued(queued)
        out.push(
            label('tickets') +
                `${bold(String(ready.length))} ready   ` +
                `${bold(String(running.length))} being built` +
                (asks.length ? yellow(`   ${asks.length} question${asks.length > 1 ? 's' : ''} for you`) : '') +
                (waiting.length ? dim(`   ${waiting.length} waiting`) : '') +
                (backBurner.length ? dim(`   ${backBurner.length} on the back burner`) : ''),
        )
        for (const t of asks) {
            out.push(yellow(`${' '.repeat(13)}question: ${t.ticket} ${t.reason ?? t.title}`))
            for (const l of askLinks(t.ticket)) out.push(`${' '.repeat(15)}${l.url}`)
        }
        for (const t of ready.slice(0, 3)) out.push(dim(`${' '.repeat(13)}next: ${t.ticket} ${t.title}`))
        for (const t of waiting) out.push(dim(`${' '.repeat(13)}waiting: ${t.ticket} ${t.title}, ${waitsOn(t)}`))
        for (const t of backBurner) out.push(dim(`${' '.repeat(13)}back burner: ${t.ticket} ${t.title}`))
    }
    out.push('')

    const pc = readMachine()
    if (pc) {
        const gb = (b: number) => Math.round(b / 1024 ** 3)
        out.push(
            label('computer') +
                `cpu ${bold(`${Math.round(pc.cpu * 100)}%`)}   load ${bold(pc.load.toFixed(1))}/${pc.cores}   memory ${bold(String(gb(pc.memUsed)))}/${gb(pc.memTotal)} GB   disk ${bold(String(Math.round(pc.diskFree / 1e9)))} GB free`,
            '',
        )
    }

    // merge queue
    if (!mq) out.push(label('merge queue') + red("can't read the queue"))
    else {
        const ind = ' '.repeat(13)
        const n = mq.queued.length + (mq.merging ? 1 : 0)
        const first: string[] = []
        if (mq.paused) first.push(yellow(`paused since ${clock(mq.paused)}`))
        if (mq.fixingMain) first.push(red(`fixing main since ${clock(mq.fixingMain)}`))
        if (mq.merging) {
            const late = now > mq.merging.endsAt
            first.push(
                `merging ${cyan(mq.merging.branch)}, ` +
                    (mq.merging.held ? 'lands after RESUME' : late ? yellow(`taking ${dur(now - mq.merging.endsAt)} longer than usual`) : `done in ${dur(mq.merging.endsAt - now)}`),
            )
        } else if (mq.push) first.push(`pushing main, done in ${dur(mq.push.endsAt - now)}`)
        else if (!n && !PROJECT.push) first.push('empty, main stays local (push off)')
        else if (!n) first.push(mq.aheadOfOrigin ? `empty, pushing ${mq.aheadOfOrigin} commits next (~${dur(mq.pushMs)})` : 'empty, main is pushed')
        else first.push(`${n} waiting`)
        out.push(label('merge queue') + first.join(', '))
        mq.queued.forEach((s, i) =>
            out.push(ind + dim(`${i + 1}. `) + `${s.branch}${s.ticket ? dim(` (${s.ticket})`) : ''}, ${s.held ? 'lands after RESUME' : `lands in ${dur(s.endsAt - now)}`}`),
        )
        for (const f of mq.failed) out.push(ind + red(`${f.branch} failed its tests`) + dim(', waiting for its session to fix it'))
        if (mq.queueDoneAt && mq.pushDoneAt)
            out.push(ind + `all landed in ${bold(dur(mq.queueDoneAt - now))}, main pushed in ${bold(dur(mq.pushDoneAt - now))}` + dim(` (${clock(mq.pushDoneAt)})`))
        if (mq.lock.ms) out.push(ind + dim(`also waiting on other tests: ${mq.lock.why}`))
        // a ticket that landed on main but is not on origin yet has left the queue and the
        // being-built list, so name it here or it shows nowhere until the push
        if (mq.aheadOfOrigin) {
            const r = spawnSync('git', ['rev-list', 'origin/main..main'], { encoding: 'utf8', cwd: REPO })
            const shas = r.status === 0 ? r.stdout.split('\n').filter(Boolean) : []
            const unpushed = landed.filter(t => t.landed && shas.some(s => s.startsWith(t.landed!)))
            const extra = mq.aheadOfOrigin - unpushed.length
            const names = unpushed.map(t => `${t.ticket} ${t.title}`)
            if (extra > 0) names.push(`${extra} other commit${extra > 1 ? 's' : ''}`)
            out.push(ind + `on main, not pushed yet: ${names.join(', ')}`)
        }
    }
    out.push('')

    // ticket sessions
    const byId = new Map(agents.map(a => [a.sessionId, a]))
    const slots = queueSlots(mq)
    out.push(bold('being built'))
    if (!running.length) out.push(dim('  nothing'))
    const linked = new Set<string>()
    for (const t of running) {
        const id = sid(t.session)
        if (id) linked.add(id)
        const a = id ? byId.get(id) : undefined
        out.push(`  ${bold(pad(t.ticket, 4))} ${t.title}`)
        if (t.about) out.push(dim(`       ${t.about}`))
        const p = progressOf(t, slots, agents, typical, now)
        let time: string
        if (p.kind === 'queue') time = cyan(`in the merge queue, lands in ${dur(p.at - now)}`)
        else if (p.kind === 'built') time = yellow((t.branch && pausedUntil(t.branch) ? '⏸\uFE0E ' : '') + (p.needs ?? 'built: try it, then tell its session to land it'))
        else if (p.kind === 'paused') time = /^([A-Z]{1,3}\d+)( and [A-Z]{1,3}\d+)* lands?$/.test(p.until) ? `waits for ${p.until.replace(/ lands?$/, '')}` : yellow(`⏸\uFE0E paused until ${p.until}`)
        else if (p.kind === 'again') time = 'working on your answer'
        else if (p.kind === 'followups') time = 'built, working on follow-ups'
        else if (p.kind === 'own')
            time =
                (p.startedAt ? `${dur(now - p.startedAt)} in, ` : '') +
                (p.at > now ? `~${dur(p.at - now)} left` : yellow(`${dur(now - p.at)} past its own estimate`)) +
                (p.what ? dim(` (${p.what})`) : '')
        else if (p.kind === 'unknown') time = dim('start time not recorded')
        else
            time =
                `${dur(now - p.startedAt)} in, ` +
                (!p.known ? dim('no estimate yet') : p.at ? `~${dur(p.at - now)} left` : yellow('longer than any ticket so far'))
        out.push(`       ${pad(a && p.kind === 'built' ? yellow('waiting for you') : sessionState(a), 16)} ${time}`)
        if (p.kind === 'built' && t.branch) for (const l of linksFor(t.branch)) out.push(`       ${l.url}`)
    }

    // the agents each session has running now (tree.ts prints the whole tree)
    const working = drawTree(busy(tree(now, running, agents)))
    if (working.length) out.push('', bold('agents'), ...working.map(l => `  ${l}`))

    // every other live Claude session in this repo, so a session on screen is never unexplained
    const rid = roadmapSessionId()
    const others = agents.filter(a => !linked.has(a.sessionId) && a.cwd?.startsWith(REPO))
    if (others.length) {
        out.push('', bold('other sessions'))
        const w = Math.min(28, Math.max(...others.map(a => a.name.length)) + 2)
        for (const a of others)
            out.push(`  ${pad(fit(a.name, w - 2), w)}${a.sessionId === rid ? 'the roadmap session, ' : dim('no ticket, ')}${sessionState(a)}`)
    }

    const done = mq && allDone(running, mq, agents, typical, now)
    if (done)
        out.push(
            '',
            `${bold('all done in')}   ${bold(`${done.late ? 'at least ' : '~'}${dur(done.at - now)}`)} ${dim(`(${clock(done.at)})`)}`,
            dim(`             every ticket being built, merged${PROJECT.push ? ' and main pushed' : ''}` + (done.unknown.length ? `; not counting ${done.unknown.join(', ')} (no estimate)` : '')),
        )
    // a link cut short opens nothing, so it wraps instead
    return out.map(l => (/^ +https?:/.test(l) ? l : fit(l, width))).join('\n')
}

// ---- loop
let cols: Ticket[][] | null = null
let ticketsAt = 0
let typical: Typical = {}
function draw() {
    const now = Date.now()
    if (!cols || now - ticketsAt > SLOW_MS) {
        const t = readTickets()
        cols = t ? t.map(c => c.tickets) : null
        ticketsAt = now
        refreshAway()
        typical = typicalTimes(cols?.[2] ?? [])
    }
    const text = frame(cols, readMq(), readAgents(), typical)
    if (ONCE || !tty) return void console.log(text)
    process.stdout.write('\x1b[H\x1b[2J' + text + '\n')
}

if (ONCE || !tty) draw()
else {
    process.stdout.write('\x1b[?1049h\x1b[?25l') // alternate screen, hide cursor
    const quit = () => {
        process.stdout.write('\x1b[?25h\x1b[?1049l')
        process.exit(0)
    }
    process.on('SIGINT', quit)
    process.on('SIGTERM', quit)
    process.stdout.on('resize', draw)
    draw()
    setInterval(draw, TICK_MS)
}
