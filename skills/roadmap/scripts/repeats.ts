// Items of a Roadmap that say the same thing twice. Pure text in, pairs out: tk.ts reads and writes the cards.
// Words count by how rare they are on the whole Roadmap, so a phrase many items share ("done when", a house
// wording) says little and two items about one file or one button stand out.

/** One item as a card holds it: its ticket, its number there (the one `tk show` prints), its text. */
export type Item = { ticket: string; n: number; text: string }
export type Pair = { a: Item; b: Item; score: number }

// The share of (weighted) words two items have in common from which they are named. Measured 2026-12-29 on the 892
// distinct items of one long-lived Roadmap: the three real repeats in it scored 0.45, 0.46 and 0.72; 33 of its
// 397,000 pairs reach 0.4, two of them among the 68 items open that day. It names pairs to read, it decides nothing.
export const ALIKE = 0.4

const FILLER = new Set(
    ('a an the of to in on at for and or is are be it its that this with by as from when not no so than then into who which ' +
        'what how can has have had was were will would should').split(' '),
)

/** An item without its source and its dropped note, which say where it came from and not what it asks. */
export const plain = (text: string) => text.replace(/\s*\((?:from:|dropped \d).*$/s, '').trim()

/** What an item asks for: its words up to `done when` or `touches`, which spell out the same wish. */
export function words(text: string): Set<string> {
    const wish = plain(text).split(/\b(?:done when|touches)\b/i)[0]
    return new Set((wish.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter(w => w.length > 1 && !FILLER.has(w)))
}

/** The pairs of `open` items that say nearly the same, most alike first; `all` is every item, to weigh the words by. */
export function alike(open: Item[], all: string[]): Pair[] {
    const seen = new Map<string, number>()
    const texts = new Set([...all, ...open.map(i => i.text)].map(plain))
    for (const t of texts) for (const w of words(t)) seen.set(w, (seen.get(w) ?? 0) + 1)
    const weigh = (ws: Iterable<string>) => {
        let sum = 0
        for (const w of ws) sum += Math.log((texts.size + 1) / (seen.get(w) ?? 1))
        return sum
    }
    const items = open.map(i => ({ i, ws: words(i.text) }))
    const out: Pair[] = []
    items.forEach((b, k) => {
        for (const a of items.slice(0, k)) {
            const both = [...a.ws].filter(w => b.ws.has(w))
            const score =
                plain(a.i.text) === plain(b.i.text) ? 1 : both.length < 2 ? 0 : weigh(both) / weigh(new Set([...a.ws, ...b.ws]))
            if (score >= ALIKE) out.push({ a: a.i, b: b.i, score })
        }
    })
    return out.sort((x, y) => y.score - x.score)
}

/** Items that say they replace one that is still open: `replaces item 1` (same ticket), `replaces T5 item 2`. */
export function replaced(open: Item[]): { by: Item; old: Item }[] {
    const out: { by: Item; old: Item }[] = []
    for (const by of open)
        for (const m of plain(by.text).matchAll(/\b(?:replaces|supersedes)\s+(?:([A-Z]+\d+)(?:'s)?,?\s+)?items?\s+(\d+(?:\s*(?:,|and|&)\s*\d+)*)/gi))
            for (const n of m[2].match(/\d+/g)!) {
                const old = open.find(i => i.ticket === (m[1]?.toUpperCase() ?? by.ticket) && i.n === Number(n) && i !== by)
                if (old) out.push({ by, old })
            }
    return out
}

/** One key for a pair of texts, whichever comes first: how a pair ruled "not the same" is remembered. */
export const pairKey = (a: string, b: string) => [plain(a), plain(b)].sort().join('\n')
