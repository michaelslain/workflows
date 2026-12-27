// uiChange: what a branch changes in a project's UI, and which design files its session never read. Shared by
// tk.ts (a ticket on this machine) and cloud.ts (one in a cloud thread, which has no project config).
import { existsSync, readFileSync } from 'node:fs'

export type Git = (...args: string[]) => string

/** The UI files changed since `base`, new ones not yet added included, stories and tests left out. */
export function uiFiles(git: Git, base: string, ui: string[]): string[] {
    const globs = ui.map(g => new Bun.Glob(g))
    return `${git('diff', '--name-only', base)}\n${git('ls-files', '--others', '--exclude-standard')}`
        .split('\n')
        .filter(f => f && globs.some(g => g.match(f)) && !/\.(stories|test)\.tsx?$/.test(f))
}

/** Whether a component's changed lines hold markup: a JSX tag, a class or a style. */
export const changesMarkup = (git: Git, base: string, file: string): boolean =>
    git('diff', base, '--', file)
        .split('\n')
        .some(l => /^[+-](?![+-])/.test(l) && /<\/?[A-Za-z][\w.]*[\s>/]|\b(class|classList|style)\s*=/.test(l))

/** The files of `read` whose text never came back from a tool in this transcript. A file that was read left its
 *  title in a tool result; a pointer to it in a goal file or a brief did not. */
export function unread(read: string[], transcript: string): string[] {
    const seen = transcript.split('\n').filter(l => l.includes('"type":"user"'))
    return read.filter(f => {
        const title = existsSync(f) ? readFileSync(f, 'utf8').match(/^# .+$/m)?.[0] : undefined
        return title && !seen.some(l => l.includes(JSON.stringify(title).slice(1, -1) + '\\n'))
    })
}

/** Boxes, rules and fills a stylesheet draws itself instead of composing the component that draws them. */
export function drawnBoxes(git: Git, base: string, files: string[]): string[] {
    return files
        .filter(f => f.endsWith('.module.css'))
        .flatMap(f =>
            git('diff', base, '--', f)
                .split('\n')
                .filter(l => l.startsWith('+') && !l.startsWith('+++') && !/^\+\s*(\/\*|\*)/.test(l))
                .flatMap(l => [...l.matchAll(/(?:^\+|[;{\s])\s*((?:border(?:-[a-z]+)?|outline|box-shadow|background(?:-color|-image)?)\s*:[^;}]*)/g)].map(m => m[1].trim()))
                .filter(d => !/:\s*(none|0|transparent|inherit|unset)$/.test(d))
                .map(d => `${f}: ${d}`),
        )
}

/** What the look a session recorded (`tk waits --looked`) leaves out, or null. A frame read once, whole and at one
 *  size, passes over a border that stops short of its corner, so both are named: the two sizes, and the lines. */
export function lookGaps(looked: string): string | null {
    const sizes = new Set(looked.match(/\b\d{3,4}x\d{3,4}\b/g))
    if (sizes.size < 2) return 'shoot each --link at a common size and at a full window, read both frames, and name them in --looked, such as "at 1280x900 and 1920x1080: …"'
    if (!/\b(lines?|borders?)\b/i.test(looked)) return 'follow every border and divider in the frames from end to end, enlarge the corners where they should meet, fix one that stops short, then add to --looked "lines <which, and where they end>", or "no lines" when it draws none'
    return null
}

/** Why the look a session recorded is not fit to ask the user with, or null. `drawn` says whether there is a screen of
 *  ours to look at: pictures, a document or a sound have no borders to follow. */
export function lookProblem(looked: string | undefined, drawn: boolean, design: boolean): string | null {
    if (drawn && !looked)
        return 'screenshot each --link as the user will open it, at a common size and at a full window (1280x900 and 1920x1080), and judge it as design, ' +
            'then add --looked "at <w>x<h> and <w>x<h>: lines <each border followed end to end, and where it ends>, alignment <ok, or what is off>, contrast <the measured text ratio, 4.5:1 or more>, ' +
            'hierarchy <what reads first, and that counters and icons do not read as part of a title>". ' +
            'Any of them failing: fix it first, never post it'
    const missing = drawn && looked ? lookGaps(looked) : null
    if (missing) return missing
    if (design && !/\bmatches\b/i.test(looked ?? ''))
        return 'screenshot the options beside a finished surface of the same kind in the app, compare the pair as design, ' +
            'give every option that surface\'s border, prompt and boxes, then add to --looked "matches <that surface>: <what the options share with it>"'
    if (looked && /(?<!\b(?:nothing|no|not|none)\s+)\b(off|fail|fails|failed|low|unclear|wrong)\b/i.test(looked)) return `the look you recorded says something fails (${looked}); fix it, then run this again`
    return null
}
