import test from 'node:test'
import assert from 'node:assert/strict'
import { unlockGate } from '../src/autoUnlock.ts'
test('automatic prompt waits for foreground, lock and enrollment, and never loops after cancellation', () => {
  const gate = unlockGate()
  assert.equal(gate.take(false, true, true, false), false)
  assert.equal(gate.take(true, false, true, false), false)
  assert.equal(gate.take(true, true, false, false), false)
  assert.equal(gate.take(true, true, true, false), true)
  assert.equal(gate.take(false, true, true, false), false)
  assert.equal(gate.take(true, true, true, false), false)
  gate.background()
  assert.equal(gate.take(true, true, true, false), true)
})
test('manual lock, timeout and PIN entry prevent automatic reopening until a fresh return', () => {
  const gate = unlockGate()
  gate.stop()
  assert.equal(gate.take(true, true, true, false), false)
  gate.background()
  assert.equal(gate.take(true, true, false, true), false)
  assert.equal(gate.take(true, true, true, false), false)
  gate.background()
  assert.equal(gate.take(true, true, true, false), true)
})
