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
// beside the pages, since a page may load a font only from its own files. `headings` in it, of the same shape, is a second family for the bar,
// h1 to h3 and whatever a panel marks data-heading. null is the dashboard's own monospace.
//
// `look` in the same file is what the panels are drawn on: null is plain, "graph-paper" a ruled sheet, or the project's own:
//   { "colors": { "page", "panel", "line", "text", "muted", "accent", "bad", "waiting", "good", "edge", "mark" },
//     "grid": { "pitch": 16, "step": 5, "line": "#9db6ff0d" } }
// A colour is a hex value, with alpha when it has 8 digits, or a pair of them, [light, dark]; `page` alone is required, and as
// one value it keeps the dashboard dark or light for everyone. `panel` fills a box, `edge` draws the frame of the page (default
// `line`), `mark` is what a graph points out (default `accent`), `waiting` is what waits for the user. `grid` rules the sheet every
// `pitch` px, 4 to 64, and a graph counts `step` lines as one step of its axes; without it the sheet is plain. A look has square
// corners. A panel's stylesheet gets the colours as --bg --panel --line --ink --soft --accent --bad --you --go --edge --hot.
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

type Family = { family: string; fallback?: string; faces: { file: string; weight?: number; style?: string }[] }
export type Font = Family & { headings?: Family | null }
/** The font as the page gets it: each face names its staged file, `font-<n>.<ext>`. */
export function fontOf(font: Font | null | undefined) {
    if (!font?.family || !font.faces?.length) return null
    const family = (f: Family, from: number) => ({ family: f.family, fallback: f.fallback ?? 'serif', faces: f.faces.map((x, i) => ({ from: x.file, file: `font-${from + i}.${x.file.split('.').pop()}`, weight: x.weight ?? 400, style: x.style ?? 'normal' })) })
    const heads = font.headings
    return { ...family(font, 0), headings: heads?.family && heads.faces?.length ? family(heads, font.faces.length) : null }
}
export function readFont(slug: string) {
    const config = overlayFile(slug, 'coordinated.json')
    return fontOf(existsSync(config) ? JSON.parse(readFileSync(config, 'utf8')).font : null)
}

const COLORS = ['page', 'panel', 'line', 'text', 'muted', 'accent', 'bad', 'waiting', 'good', 'edge', 'mark']
const isHex = (c: unknown) => typeof c === 'string' && /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(c)
/** What in a project's `look` the page would leave out, one line each: it draws the rest without a word. */
export function lookFaults(look: unknown): string[] {
    if (look == null || look === 'graph-paper') return []
    const l = look as { colors?: Record<string, unknown>; grid?: { pitch?: unknown; step?: unknown; line?: unknown } | null }
    if (typeof look !== 'object' || !l.colors) return ['look is null, "graph-paper", or an object with "colors"']
    const isShade = (c: unknown) => isHex(c) || (Array.isArray(c) && c.length === 2 && c.every(isHex))
    return [
        ...('page' in l.colors ? [] : ['look has no "page" colour, so none of it is used']),
        ...Object.entries(l.colors).flatMap(([k, c]) => (!COLORS.includes(k) ? [`look has no colour called "${k}": ${COLORS.join(', ')}`] : isShade(c) ? [] : [`"${k}" is not a hex colour or a [light, dark] pair of them`])),
        ...(l.grid && !(Number(l.grid.pitch) >= 4 && Number(l.grid.pitch) <= 64) ? ['the grid needs a "pitch" of 4 to 64 px'] : []),
        ...(l.grid?.line !== undefined && !isShade(l.grid.line) ? ['the grid\'s "line" is not a hex colour or a pair of them'] : []),
    ]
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
    const config = overlayFile(PROJECT.slug, 'coordinated.json')
    for (const f of existsSync(config) ? lookFaults(JSON.parse(readFileSync(config, 'utf8')).look) : []) console.error(`look: ${f}`)
    if (process.argv[2] === 'stage') {
        const dir = join(REPO, '.claude/coord/dashboard')
        mkdirSync(dir, { recursive: true })
        const faces = (f => [...(f?.faces ?? []), ...(f?.headings?.faces ?? [])])(readFont(PROJECT.slug)).map(f => ({ as: f.file, from: join(REPO, f.from) })).filter(f => existsSync(f.from))
        const files = [{ as: 'index.html', from: SHELL }, ...panels.map(p => ({ as: p.file, from: p.path })), ...faces].map(f => {
            cpSync(f.from, join(dir, f.as))
            return { as: f.as, path: join(dir, f.as) }
        })
        console.log(JSON.stringify({ files }, null, 2))
    } else for (const p of panels) console.log(`${p.name}\t${p.file}\t${p.script ?? 'built in'}`)
}
