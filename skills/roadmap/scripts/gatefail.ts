// gatefail: which tests failed in a landing gate's log, so a red gate is cleared for the file that failed and no other.
// It reads what bun test prints: `<file>:` before a file's results, `(fail) <test> [<time>]` for each failure.

export type Failed = { file: string | null; tests: string[] }

/** The failures of a log by file, in its order. Empty for a gate that failed on something else, or prints another way. */
export function failedTests(log: string): Failed[] {
    const by = new Map<string | null, string[]>()
    let file: string | null = null
    for (const raw of log.replace(/\x1b\[[0-9;]*m/g, '').split('\n')) {
        const l = raw.trimEnd()
        const at = l.match(/^(\S+\.(?:test|spec)\.\w+):$/)
        if (at) file = at[1]
        const bad = l.match(/^\(fail\) (.+?)(?: \[[\d.]+m?s\])?$/)
        if (!bad) continue
        const tests = by.get(file) ?? by.set(file, []).get(file)!
        if (!tests.includes(bad[1])) tests.push(bad[1])
    }
    return [...by].map(([f, tests]) => ({ file: f, tests }))
}

/** One line naming what failed; '' when the log names nothing. */
export const failedLine = (failed: Failed[]): string =>
    failed.slice(0, 5).map(f => `${f.file ?? 'a file the log does not name'} (${f.tests.slice(0, 3).join(' | ')}${f.tests.length > 3 ? ` and ${f.tests.length - 3} more` : ''})`).join(', ') + (failed.length > 5 ? ` and ${failed.length - 5} more files` : '')

/** The failed files `why` does not name, by path or by file name. */
export const notNamed = (failed: Failed[], why: string): string[] =>
    failed.flatMap(f => (f.file && !why.includes(f.file.split('/').pop()!) ? [f.file] : []))
