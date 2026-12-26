import test from 'node:test'
import assert from 'node:assert/strict'
import { previewSlot, previewText, type Preview } from '../src/sendPreview.ts'

test('show immediately, ignore double taps and yield to the persisted outgoing message', () => {
  let local: Preview | undefined
  const begin = previewSlot((view) => {
    local = view
  })
  assert.equal(begin('a', '   '), undefined)
  const finish = begin('a', 'single text')!
  assert.equal(previewText(local, 'a', false), 'single text')
  assert.equal(begin('a', 'single text'), undefined)
  assert.equal(previewText(local, 'a', true), undefined)
  finish()
  assert.equal(local, undefined)
})
test('cancellation and preflight errors release the original input without creating history', async () => {
  let local: Preview | undefined
  const begin = previewSlot((view) => {
    local = view
  })
  const draft = 'Before confirmation'
  const cancel = begin('peer', draft)!
  cancel()
  assert.equal(previewText(local, 'peer', false) ?? draft, draft)
  const finish = begin('peer', draft)!
  await assert.rejects(Promise.reject(new Error('offline')).finally(finish))
  assert.equal(local, undefined)
  assert.ok(begin('peer', draft))
})
test('group preview stays in its channel and cannot reappear between deliveries or clear a later send', () => {
  let local: Preview | undefined
  const begin = previewSlot((view) => {
    local = view
  })
  const done = begin('General', 'same')!
  assert.equal(previewText(local, 'News', false), undefined)
  assert.equal(previewText(local, 'General', false), 'same')
  assert.equal(previewText(local, 'General', true), undefined)
  done()
  assert.equal(previewText(local, 'General', false), undefined)
  const next = begin('General', 'same')!
  done()
  assert.equal(previewText(local, 'General', false), 'same')
  next()
  assert.equal(local, undefined)
})
