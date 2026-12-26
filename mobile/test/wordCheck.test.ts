import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { generate } from '../src/core.ts'
import { strings, languages } from '../src/i18n.ts'
import {
  startWords,
  prepareQuiz,
  currentWord,
  forward,
  previousWord,
  countFor,
  type WordStep,
} from '../src/wordCheck.ts'

test('a wallet requires writing and checking all 24 + 12 positions in order, including repeated words', async () => {
  for (const words of [generate(randomBytes(48)), generate(new Uint8Array(48))]) {
    const quiz = await prepareQuiz(words, async () => randomBytes(48))
    const all = [...words.mnemonic.split(' '), ...words.passphrase.split(' ')]
    assert.equal(quiz.length, 36)
    let step: WordStep = startWords
    let checked = 0
    for (const part of ['mnemonic', 'passphrase'] as const) {
      const list = words[part].split(' ')
      assert.equal(list.length, countFor(part))
      for (const [index, word] of list.entries()) {
        assert.deepEqual(step, { phase: 'write', part, index })
        assert.ok(currentWord(words, step) === word)
        step = forward(words, step)
      }
      for (const [index, word] of list.entries()) {
        assert.deepEqual(step, { phase: 'check', part, index })
        const choices = quiz[checked]
        assert.equal(choices.length, 4)
        assert.equal(new Set(choices).size, 4)
        assert.equal(choices.filter((w) => all.includes(w)).length, 1)
        assert.ok(choices.includes(word))
        assert.equal(forward(words, step), step)
        for (const wrong of choices.filter((w) => w !== word)) {
          assert.equal(forward(words, step, wrong), step)
        }
        step = forward(words, step, word)
        checked++
      }
      if (part === 'mnemonic') {
        assert.equal(checked, 24)
        assert.equal(step.phase, 'between')
        step = forward(words, step)
      }
    }
    assert.equal(checked, 36)
    assert.equal(step.phase, 'done')
    assert.equal(forward(words, step), step)
  }
})
test('review goes back through the selected phrase without skipping its verification', () => {
  const words = generate(randomBytes(48))
  assert.equal(previousWord(startWords), undefined)
  assert.deepEqual(previousWord(forward(words, startWords)), startWords)
  for (const part of ['mnemonic', 'passphrase'] as const) {
    const first = previousWord({ phase: 'check', index: 8, part })!
    assert.deepEqual(first, { phase: 'write', index: 0, part })
    let step = first
    for (let i = 0; i < countFor(part); i++) step = forward(words, step)
    assert.deepEqual(step, { phase: 'check', index: 0, part })
  }
  const pause = previousWord({ phase: 'write', index: 0, part: 'passphrase' })!
  assert.equal(pause.phase, 'between')
  assert.deepEqual(previousWord(pause), { phase: 'check', index: 23, part: 'mnemonic' })
  assert.deepEqual(previousWord({ phase: 'done', part: 'passphrase', index: 11 }), {
    phase: 'check',
    index: 11,
    part: 'passphrase',
  })
})
test('quiz handles collisions and clears temporary random buffers even when the source fails', async () => {
  const words = generate(randomBytes(48))
  const chunks: Uint8Array[] = []
  const quiz = await prepareQuiz(words, async () => {
    const block = new Uint8Array(48).fill(255)
    chunks.push(block)
    return block
  })
  assert.equal(quiz.length, 36)
  assert.ok(quiz.every((options) => new Set(options).size === 4))
  assert.ok(chunks.every((block) => block.every((byte) => byte === 0)))
  const invalid = new Uint8Array(4).fill(127)
  await assert.rejects(prepareQuiz(words, async () => invalid))
  assert.ok(invalid.every((byte) => byte === 0))
  await assert.rejects(prepareQuiz({ ...words, passphrase: '' }, async () => assert.fail()))
})
test('connection notices cover the mobile IPFS and faucet hosts and all languages', () => {
  const read = (file: string) => readFileSync(new URL('../' + file, import.meta.url), 'utf8')
  const guide = read('src/ConnectionGuide.tsx')
  for (const file of [
    'ios/Xavuo/XavuoDevice.swift',
    'android/app/src/main/java/com/xavuo/testnet/XavuoDevice.kt',
    'src/transport.ts',
  ]) {
    const hosts = read(file).match(
      /(?:ipfs\.[a-z.]+|gateway\.pinata\.cloud|faucet\.altnet\.rippletest\.net)/g
    )
    assert.ok(hosts?.length)
    for (const host of hosts!) assert.ok(guide.includes(host))
  }
  for (const key of [
    'noServers',
    'noCloud',
    'ledgerDetails',
    'testDetails',
    'alertDetails',
    'deviceDetails',
    'artDetails',
    'seedRole',
    'passRole',
    'bothRoles',
    'pinRole',
  ] as const) {
    assert.equal(strings[key].length, languages.length)
    assert.ok(strings[key].every((value) => value.length > 0))
  }
})
