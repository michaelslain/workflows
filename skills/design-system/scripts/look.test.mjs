// Run by `node --test` with the other script tests (node reads the .ts directly).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { crop, decodePng, diff, encodePng, storiesOf, unsteady, within } from './look.ts'

test('a wait on something that never answers ends', async () => {
    assert.equal(await within(new Promise(() => {}), 20), null)
    assert.equal(await within(Promise.resolve('tab'), 1000), 'tab')
})

const blank = (w, h) => ({ w, h, px: new Uint8Array(w * h * 4).fill(255) })
const dot = (img, x, y) => img.px.set([0, 0, 0, 255], (y * img.w + x) * 4)

test('a frame survives being written and read back', () => {
    const img = blank(7, 5)
    dot(img, 3, 2)
    const back = decodePng(encodePng(img))
    assert.deepEqual([back.w, back.h], [7, 5])
    assert.deepEqual([...back.px], [...img.px])
})

test('equal frames are the same; a changed one gives its count and box', () => {
    const a = blank(40, 30), b = blank(40, 30)
    assert.equal(diff(a, b), null)
    dot(b, 10, 4)
    dot(b, 12, 9)
    assert.deepEqual(diff(a, b), { count: 2, box: { x: 10, y: 4, w: 3, h: 6 } })
    assert.deepEqual(diff(a, blank(40, 31)).box, { x: 0, y: 0, w: 40, h: 31 })
})

test('a crop is padded, cut to the frame and enlarged by whole pixels', () => {
    const img = blank(40, 30)
    dot(img, 1, 1)
    const c = crop(img, { x: 1, y: 1, w: 1, h: 1 }, 2, 3)
    assert.deepEqual([c.w, c.h], [12, 12])
    assert.deepEqual([...c.px.subarray((3 * 12 + 3) * 4, (3 * 12 + 3) * 4 + 3)], [0, 0, 0])
    assert.deepEqual([...c.px.subarray(0, 3)], [255, 255, 255])
})

test('changed files map to their stories; the rest is unseen or wide', () => {
    const stories = [
        { id: 'ui-card--default', importPath: './src/ui/Card.stories.tsx' },
        { id: 'ui-card--typed', importPath: './src/ui/Card.stories.tsx' },
        { id: 'ui-text--default', importPath: './src/ui/Text.stories.tsx' },
        { id: 'chat-card--default', importPath: './src/chat/Card.stories.tsx' },
    ]
    const r = storiesOf(['app/src/ui/Card.module.css', 'app/src/ui/Text.stories.tsx', 'app/src/ui/Rule.tsx', 'app/src/global.css', 'app/src/ui/Card.test.ts', 'core/src/graph.ts'], stories)
    assert.deepEqual(r.ids, ['ui-card--default', 'ui-card--typed', 'ui-text--default'])
    assert.deepEqual(r.unseen, ['app/src/ui/Rule.tsx'])
    assert.deepEqual(r.wide, ['app/src/global.css'])
})

test('what moves between two frames of one build is not a change', () => {
    const a = blank(20, 20), a2 = blank(20, 20), b = blank(20, 20)
    dot(a2, 3, 3)
    dot(b, 3, 3)
    assert.equal(diff(a, b, [unsteady(a, a2)]), null)
    dot(b, 10, 10)
    assert.deepEqual(diff(a, b, [unsteady(a, a2), null]).box, { x: 10, y: 10, w: 1, h: 1 })
    assert.equal(unsteady(a, blank(20, 20)), null)
})
