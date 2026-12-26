import test from 'node:test'
import assert from 'node:assert/strict'
import { inactivity, delays, delayFor } from '../src/inactivity.ts'

test('activity extends the original five-minute deadline, idle expiry runs once', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1 })
  let locks = 0
  const idle = inactivity(delayFor(undefined), () => locks++)
  for (let i = 0; i < 12; i++) {
    t.mock.timers.tick(60000)
    idle.touch()
    assert.equal(locks, 0)
  }
  t.mock.timers.tick(299999)
  assert.equal(locks, 0)
  t.mock.timers.tick(1)
  assert.equal(locks, 1)
  idle.touch()
  t.mock.timers.tick(600000)
  assert.equal(locks, 1)
})
test('every allowed delay, Never, cancellation and unknown saved values', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1 })
  for (const value of [undefined, null, -5, '0', NaN, 99]) assert.equal(delayFor(value), 5)
  for (const minutes of delays) {
    let locks = 0
    const idle = inactivity(minutes, () => locks++)
    t.mock.timers.tick((minutes || 60) * 60000 - 1)
    assert.equal(locks, 0)
    t.mock.timers.tick(1)
    assert.equal(locks, minutes ? 1 : 0)
    idle.stop()
  }
  const disabled = inactivity(1, () => assert.fail('old setting should be cancelled'))
  disabled.stop()
  t.mock.timers.tick(120000)
})
test('a delayed timer cannot be bypassed by a touch after expiry', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let time = 1000,
    locks = 0
  const idle = inactivity(
    1,
    () => locks++,
    () => time
  )
  time += 60001
  idle.touch()
  assert.equal(locks, 1)
  t.mock.timers.tick(120000)
  assert.equal(locks, 1)
})
