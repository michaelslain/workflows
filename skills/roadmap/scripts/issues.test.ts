import { expect, test } from 'bun:test'
import { comment, due, named, repoOf } from './issues.ts'

const row = (ticket: string, items: string, landed?: string) => ({ ticket, title: ticket, about: `does ${ticket}`, items, landed })
const all = () => true

test('an item names its issue in so many words', () => {
    expect(named('"fix it", GitHub issue 22: the name changes')).toEqual([22])
    expect(named('GitHub issue #7 and github issue 8')).toEqual([7, 8])
    expect(named('not just for this issue 9, or #9')).toEqual([])
})

test('due once every item that names it is done and its commits are pushed', () => {
    const done = row('A1', '- [x] GitHub issue 5: a', 'aaa')
    expect(due([done], all)).toEqual([{ issue: 5, shas: ['aaa'], tickets: ['A1'], about: ['does A1'] }])
    expect(due([done], () => false)).toEqual([])
    expect(due([done, row('A2', '- [ ] GitHub issue 5: the rest')], all)).toEqual([])
    expect(due([done, row('A2', '- [x] GitHub issue 5: the rest', 'bbb')], all)[0].shas).toEqual(['aaa', 'bbb'])
    expect(due([done, row('A2', '- [x] GitHub issue 5: the rest', 'bbb')], s => s === 'aaa')).toEqual([])
})

test('dropped work alone fixes nothing, and work built but not landed is not pushed', () => {
    expect(due([row('A1', '- [-] GitHub issue 5: a', 'aaa')], all)).toEqual([])
    expect(due([row('A1', '- [x] GitHub issue 5: a')], all)).toEqual([])
})

test('the comment is the link and the line, nothing else', () => {
    expect(repoOf('https://github.com/me/app.git\n')).toBe('me/app')
    expect(repoOf('git@github.com:me/app.git')).toBe('me/app')
    expect(repoOf('https://gitlab.com/me/app')).toBe(null)
    expect(comment('me/app', ['aaa'], ' The name\nchanges. ')).toBe('Fixed in https://github.com/me/app/commit/aaa\n\nThe name changes.')
})
