import test from 'node:test'
import assert from 'node:assert/strict'
import { unlockGate, unlockTiming } from '../src/autoUnlock.ts'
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

test('only iOS biometric success uses the brief transition, including reduced motion', () => {
  const fast = unlockTiming('biometric', true, false)
  assert.equal(fast.lead + fast.visible, 640)
  assert.ok(fast.caption + 360 <= fast.visible)
  const reduced = unlockTiming('biometric', true, true)
  assert.equal(reduced.lead + reduced.visible, 150)
  for (const method of ['pin', 'create'] as const) {
    assert.deepEqual(unlockTiming(method, true, false), unlockTiming('biometric', false, false))
    assert.equal(unlockTiming(method, true, false).visible, 1550)
  }
})
