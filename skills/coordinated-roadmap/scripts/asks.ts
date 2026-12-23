#!/usr/bin/env bun
// asks: what a thread outside the Roadmap needs from the user, shown on the dashboard under "Waiting for you"
// beside the tickets, because the dashboard is the one place the user looks.
//   bun asks.ts add <id> --title "<what it is>" --ask "<one line: what the user decides or does>"
//                        [--link "<url> <label>"]... [--todo | --back-burner]
//                                  add or replace the ask with this id (a ticket number or a short name).
//                                  --todo: something they do (a purchase, a date), not a question;
//                                  --back-burner: nothing is asked, it waits on the user's word on purpose
//   bun asks.ts done <id>          remove it once the user answered or it no longer applies
//   bun asks.ts list               one line each
// Kept in <main checkout>/.claude/coord/asks.json; scripts/snapshot.ts sends it to the page.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { REPO } from '../../roadmap/scripts/state.ts'

export type Ask = { id: string; title: string; ask: string; links: { url: string; label: string }[]; held: boolean; kind?: 'question' | 'todo'; at: number }
export const ASKS = join(REPO, '.claude/coord/asks.json')

export function readAsks(): Ask[] {
    try {
        return existsSync(ASKS) ? (JSON.parse(readFileSync(ASKS, 'utf8')) as Ask[]) : []
    } catch {
        return []
    }
}

function write(asks: Ask[]) {
    mkdirSync(dirname(ASKS), { recursive: true })
    const tmp = `${ASKS}.${process.pid}.tmp`
    writeFileSync(tmp, JSON.stringify(asks, null, 2) + '\n')
    renameSync(tmp, ASKS)
}

if (import.meta.main) {
    const [cmd, id] = process.argv.slice(2)
    const flag = (name: string) => {
        const i = process.argv.indexOf(`--${name}`)
        return i > 0 ? process.argv[i + 1] : undefined
    }
    const die = (m: string): never => {
        console.error(`asks: ${m}`)
        process.exit(1)
    }
    const asks = readAsks()
    if (cmd === 'add') {
        const title = flag('title')?.trim()
        const ask = flag('ask')?.trim()
        // --held is the flag's earlier name
        const held = process.argv.includes('--back-burner') || process.argv.includes('--held')
        if (!id || id.startsWith('--') || !title || !ask) die('add <id> --title "<what it is>" --ask "<one line>" [--link "<url> <label>"]... [--back-burner]')
        const links = process.argv.flatMap((a, i) => {
            if (a !== '--link') return []
            const [url, ...words] = (process.argv[i + 1] ?? '').trim().split(/\s+/)
            if (!/^https?:\/\//.test(url)) die(`--link needs an http(s) url first: ${process.argv[i + 1]}`)
            return [{ url, label: words.join(' ') || 'open' }]
        })
        const kind = process.argv.includes('--todo') ? 'todo' : 'question'
        write([...asks.filter(a => a.id !== id), { id: id!, title: title!, ask: ask!, links, held, kind, at: Date.now() }])
        console.log(`${held ? 'back burner' : kind} ${id}: ${ask}`)
    } else if (cmd === 'done') {
        if (!asks.some(a => a.id === id)) die(`no ask ${id}`)
        write(asks.filter(a => a.id !== id))
        console.log(`done ${id}`)
    } else if (cmd === 'list' || !cmd) {
        for (const a of asks) console.log(`${a.held ? 'back burner' : 'asks'} ${a.id}: ${a.title} // ${a.ask}${a.links.map(l => ` ${l.url}`).join('')}`)
        if (!asks.length) console.log('no asks')
    } else die(`unknown command ${cmd}: add, done or list`)
}
