// watcher: which process watches a project's run now. Every project on the machine runs the same watch.ts,
// so a search of the process list by name finds another project's and calls this one watched.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const file = (repo: string) => join(repo, '.claude/coord/watcher.pid')

/** Records this process as the project's watcher. */
export function markWatcher(repo: string, pid = process.pid) {
    mkdirSync(join(repo, '.claude/coord'), { recursive: true })
    writeFileSync(file(repo), `${pid}\n`)
}

/** Whether the project's recorded watcher is still running. The command is read too: a pid is used again. */
export function watcherRuns(repo: string, isWatcher = /\b(watch|capacity)\.ts\b/): boolean {
    if (!existsSync(file(repo))) return false
    const pid = Number(readFileSync(file(repo), 'utf8'))
    return pid > 0 && isWatcher.test(spawnSync('ps', ['-o', 'command=', '-p', String(pid)], { encoding: 'utf8' }).stdout ?? '')
}
