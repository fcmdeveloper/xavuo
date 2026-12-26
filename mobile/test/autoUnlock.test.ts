import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { symbol } from '../src/brand.ts'
import { unlockGate, unlockTiming, unlockSurface } from '../src/autoUnlock.ts'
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

test('iOS shows a static mark until Face ID, then an unlocking label until the active success frame', () => {
  assert.equal(unlockSurface('start', false, false, false, false), 'mark')
  assert.equal(unlockSurface('locked', true, false, false, false), 'mark')
  assert.equal(unlockSurface('locked', true, true, false, false), 'unlocking')
  assert.equal(unlockSurface('success', true, true, true, false), 'unlocking')
  assert.equal(unlockSurface('success', true, true, true, true), 'content')
  // Cancel returns to the PIN form and a stale prompt cannot mask the home screen.
  assert.equal(unlockSurface('locked', false, true, false, false), 'content')
  assert.equal(unlockSurface('home', true, true, true, false), 'content')
  assert.equal(unlockSurface('success', false, false, false, false), 'content')
})

test('launch and inactive iOS scenes use the same approved mark and cover the whole window', () => {
  const read = (file: string) => readFileSync(new URL('../ios/Xavuo/' + file, import.meta.url), 'utf8')
  const svg = read('Images.xcassets/XavuoMark.imageset/XavuoMark.svg')
  assert.ok(svg.includes('d="' + symbol + '"') && svg.includes('#A3F4CE') && svg.includes('#101820'))
  assert.ok(read('LaunchScreen.storyboard').includes('image="XavuoMark"'))
  const scene = read('SceneDelegate.swift')
  assert.ok(scene.includes('UIImage(named: "XavuoMark")'))
  assert.match(
    scene,
    /sceneWillResignActive[\s\S]*shield.frame = window.bounds[\s\S]*window.addSubview\(shield\)/
  )
  assert.match(scene, /sceneDidEnterBackground[^{}]*\{\s*clearPrompt\(\)/)
  assert.match(scene, /sceneDidBecomeActive[\s\S]*shield.removeFromSuperview\(\)/)
})
