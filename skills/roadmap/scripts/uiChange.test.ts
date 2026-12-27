import { expect, test } from 'bun:test'
import { lookGaps, lookProblem } from './uiChange.ts'

test('a recorded look names two sizes and the lines it followed', () => {
    expect(lookGaps('the whole window, matches the app: same sidebar, note and board')).toContain('full window')
    expect(lookGaps('at 1440x900 and 1440x900: lines all meet')).toContain('full window')
    expect(lookGaps('at 1280x900 and 1920x1080: alignment ok, contrast 7:1')).toContain('end to end')
    expect(lookGaps('at 1280x900 and 1920x1080: lines run to the window edge, alignment ok')).toBeNull()
    expect(lookGaps('at 1280x900 and 1920x1080: no lines, contrast 7:1')).toBeNull()
})

test('a look is asked for only where the app draws something', () => {
    expect(lookProblem(undefined, true, false)).toContain('screenshot each')
    expect(lookProblem('every clip shows the made-up vault, the pointer is visible', false, false)).toBeNull()
    expect(lookProblem('at 1280x900 and 1920x1080: lines whole', true, true)).toContain('matches')
    expect(lookProblem('at 1280x900 and 1920x1080: lines whole, alignment off by 2px', true, false)).toContain('something fails')
    expect(lookProblem('at 1280x900 and 1920x1080: lines whole, nothing off', true, false)).toBeNull()
})
