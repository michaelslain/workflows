// help: `--help` prints the comment a script starts with and runs nothing. A script whose commands change something calls this
// before anything else: an option it does not know is ignored, so without this `--help` ran the command.
import { readFileSync } from 'node:fs'

/** The comment a script starts with, under its shebang. */
export function headerOf(source: string): string {
    const lines = source.split('\n').filter((l, i) => i > 0 || !l.startsWith('#!'))
    const end = lines.findIndex(l => !l.startsWith('//'))
    return lines
        .slice(0, end < 0 ? undefined : end)
        .map(l => l.replace(/^\/\/ ?/, ''))
        .join('\n')
}

export function helpIfAsked(file: string): void {
    if (!process.argv.slice(2).some(a => a === '--help' || a === '-h')) return
    console.log(headerOf(readFileSync(file, 'utf8')))
    process.exit(0)
}
