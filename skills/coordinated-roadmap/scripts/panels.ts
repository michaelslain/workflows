#!/usr/bin/env bun
// panels: what a project's dashboard shows. The dashboard is ONE artifact: a shell page with a
// bar of views that draws one panel at a time, inside the page itself (no frame). A panel is an
// ordinary page file plus one document of data in the artifact's database.
//
//   panels.ts [--project <slug>]         the panels, one per line: name, page file, data script or `built in`
//   panels.ts stage [--project <slug>]   copies the shell and every panel's page into the repo's
//                                        .claude/coord/dashboard/ and prints the file list to publish, as JSON
//
// `panels` in the project's coordinated.json lists them in order; null is the three built in. An entry is
// "roadmap", "agents", "scheduled", or one of the project's own: { "name", "html", "script" }, both files in its
// overlay. The page reads `dashboard/now` as any standalone page does; in the dashboard that is its own
// document. The script prints the panel's data as JSON.
// There the page's styles sit in a shadow tree, so a rule that starts `:host` holds only in the dashboard: it takes the
// dashboard's margins, or sizes a graph to `--tile-h`, the height the panel has. Its host always carries `data-solo`,
// and a long panel scrolls. The dashboard opens on the first panel.
// On a ruled sheet the host's `data-paper` is "<pitch of the fine lines in px>,<fine lines to one step of a graph's axes>".
//
// `font` in the same file sets the dashboard's typeface, for a project with its own: { "family", "fallback",
// "faces": [{ "file": "<path from the repo's root>", "weight": 400, "style": "normal" }] }. The files are staged
// beside the pages, since a page may load a font only from its own files. null is the dashboard's own monospace.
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
    scheduled: { name: 'scheduled', title: 'Scheduled', file: 'scheduled.html', path: join(PAGE, 'scheduled.html'), doc: 'dashboard/scheduled' },
}
export const SHELL = join(PAGE, 'dashboard.html')

export type Font = { family: string; fallback?: string; faces: { file: string; weight?: number; style?: string }[] }
/** The font as the page gets it: each face names its staged file, `font-<n>.<ext>`. */
export function fontOf(font: Font | null | undefined) {
    if (!font?.family || !font.faces?.length) return null
    return { family: font.family, fallback: font.fallback ?? 'serif', faces: font.faces.map((f, i) => ({ from: f.file, file: `font-${i}.${f.file.split('.').pop()}`, weight: f.weight ?? 400, style: f.style ?? 'normal' })) }
}
export function readFont(slug: string) {
    const config = overlayFile(slug, 'coordinated.json')
    return fontOf(existsSync(config) ? JSON.parse(readFileSync(config, 'utf8')).font : null)
}

/** The panels of a project's dashboard, in order. An entry that names nothing usable is left out. */
export function panelsOf(slug: string, list: (string | Own)[] | null | undefined): Panel[] {
    const seen = new Set<string>()
    return (list ?? ['roadmap', 'agents', 'scheduled']).flatMap((e): Panel[] => {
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
        const faces = (readFont(PROJECT.slug)?.faces ?? []).map(f => ({ as: f.file, from: join(REPO, f.from) })).filter(f => existsSync(f.from))
        const files = [{ as: 'index.html', from: SHELL }, ...panels.map(p => ({ as: p.file, from: p.path })), ...faces].map(f => {
            cpSync(f.from, join(dir, f.as))
            return { as: f.as, path: join(dir, f.as) }
        })
        console.log(JSON.stringify({ files }, null, 2))
    } else for (const p of panels) console.log(`${p.name}\t${p.file}\t${p.script ?? 'built in'}`)
}
