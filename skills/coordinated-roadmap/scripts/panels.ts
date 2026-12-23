#!/usr/bin/env bun
// panels: what a project's dashboard shows. The dashboard is ONE artifact: a shell page that cuts its
// window into equal tiles and draws one panel in each, inside the page itself (no frame). A panel is an
// ordinary page file plus one document of data in the artifact's database.
//
//   panels.ts [--project <slug>]         the panels, one per line: name, page file, data script or `built in`
//   panels.ts stage [--project <slug>]   copies the shell and every panel's page into the repo's
//                                        .claude/coord/dashboard/ and prints the file list to publish, as JSON
//
// `panels` in the project's coordinated.json lists them in order; null is the two built in. An entry is
// "roadmap", "agents", or one of the project's own: { "name", "html", "script" }, both files in its
// overlay. The page reads `dashboard/now` as any standalone page does; in the dashboard that is its own
// document. The script prints the panel's data as JSON.
import { cpSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { overlayFile } from '../../roadmap/scripts/project.ts'

export type Panel = { name: string; title: string; file: string; path: string; doc: string; script: string | null }
type Own = { name: string; title?: string; html: string; script?: string }

const PAGE = join(import.meta.dir, '..', 'page')
const BUILT_IN: Record<string, Omit<Panel, 'script'>> = {
    // the roadmap keeps `now`: audit.ts watches that document's heartbeat
    roadmap: { name: 'roadmap', title: 'Roadmap', file: 'roadmap.html', path: join(PAGE, 'index.html'), doc: 'dashboard/now' },
    agents: { name: 'agents', title: 'Agents', file: 'agents.html', path: join(PAGE, 'agents.html'), doc: 'dashboard/agents' },
}
export const SHELL = join(PAGE, 'dashboard.html')

/** The panels of a project's dashboard, in order. An entry that names nothing usable is left out. */
export function panelsOf(slug: string, list: (string | Own)[] | null | undefined): Panel[] {
    const seen = new Set<string>()
    return (list ?? ['roadmap', 'agents']).flatMap((e): Panel[] => {
        const p: Panel | null =
            typeof e === 'string'
                ? BUILT_IN[e] ? { ...BUILT_IN[e], script: null } : null
                : /^[a-z][a-z0-9-]*$/.test(e?.name ?? '') && !BUILT_IN[e.name] && e.html
                  ? { name: e.name, title: e.title ?? e.name, file: `${e.name}.html`, path: overlayFile(slug, e.html), doc: `dashboard/${e.name}`, script: e.script ? overlayFile(slug, e.script) : null }
                  : null
        if (!p || seen.has(p.name) || !existsSync(p.path)) return []
        seen.add(p.name)
        return [p]
    })
}

export function readPanels(slug: string): Panel[] {
    const config = overlayFile(slug, 'coordinated.json')
    return panelsOf(slug, existsSync(config) ? JSON.parse(readFileSync(config, 'utf8')).panels : null)
}

if (import.meta.main) {
    const { PROJECT, REPO } = await import('../../roadmap/scripts/state.ts')
    const panels = readPanels(PROJECT.slug)
    if (process.argv[2] === 'stage') {
        const dir = join(REPO, '.claude/coord/dashboard')
        mkdirSync(dir, { recursive: true })
        const files = [{ as: 'index.html', from: SHELL }, ...panels.map(p => ({ as: p.file, from: p.path }))].map(f => {
            cpSync(f.from, join(dir, f.as))
            return { as: f.as, path: join(dir, f.as) }
        })
        console.log(JSON.stringify({ files }, null, 2))
    } else for (const p of panels) console.log(`${p.name}\t${p.file}\t${p.script ?? 'built in'}`)
}
