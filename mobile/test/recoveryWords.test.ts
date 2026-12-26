import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { wordlist } from '@scure/bip39/wordlists/english.js'
import { generate, identify } from '../src/core.ts'
import {
  beginEntry,
  chooseWord,
  editWord,
  completed,
  continueEntry,
  readyWords,
  suggestions,
  emptyWords,
  type Entry,
} from '../src/recoveryWords.ts'

test('English suggestions require an explicit choice and cover all words with at most four letters', () => {
  for (const word of wordlist) {
    assert.ok(suggestions(word.slice(0, 4)).includes(word))
    assert.ok(suggestions(word).includes(word))
  }
  for (const prefix of ['', 'a', 'árbol', 'AB', 'algo ', 'auto\n', '12', 'zzzz'])
    assert.equal(suggestions(prefix).length, 0)
  const start = beginEntry(emptyWords)
  const s = { ...start, prefix: 'ab' }
  assert.equal(chooseWord(s, 'árbol'), s)
  assert.equal(chooseWord(s, 'zoo'), s)
  assert.equal(chooseWord(start, 'abandon'), start)
})
test('guided restoration recreates the same identity in order, including repeated words', async () => {
  for (const words of [generate(new Uint8Array(48)), generate(randomBytes(48))]) {
    let s = beginEntry(emptyWords)
    const all = (words.mnemonic + ' ' + words.passphrase).split(' ')
    for (const [index, word] of all.entries()) {
      assert.equal(completed(s), undefined)
      if (index === 24) {
        assert.equal(s.stage, 'seed')
        assert.equal(chooseWord(s, word), s)
        s = continueEntry(s.values, true)
      }
      assert.equal(s.index, index)
      assert.equal(s.prefix, '')
      assert.equal(s.stage, 'input')
      s = chooseWord({ ...s, prefix: word.slice(0, 4) }, word)
    }
    const result = completed(s)
    assert.ok(result && readyWords(result))
    assert.ok((await identify(result)).account === (await identify(words)).account)
    assert.equal(beginEntry(emptyWords).values.length, 0)
    assert.ok(completed(beginEntry(result)))
  }
})
function replace(s: Entry, i: number, value: string) {
  const editing = editWord(s, i)
  assert.equal(completed(editing), undefined)
  return chooseWord({ ...editing, prefix: value }, value)
}
test('bad seed or passphrase checksum can be repaired by position without losing any later words', () => {
  const words = generate(randomBytes(48))
  const full = beginEntry(words)
  for (const i of [0, 23, 24, 35]) {
    const wrong = wordlist
      .slice(0, 64)
      .map((w) => replace(full, i, w))
      .find((s) => s.stage === 'invalid')
    assert.ok(wrong)
    assert.equal(wrong.index, i < 24 ? 23 : 35)
    assert.equal(completed(wrong), undefined)
    const fixed = replace(wrong, i, full.values[i])
    assert.ok(completed(fixed))
    assert.ok(fixed.values.every((word, n) => full.values[n] === word))
  }
  const partial = continueEntry(full.values.slice(0, 28), true)
  assert.equal(replace(partial, 3, full.values[3]).index, 28)
  assert.equal(editWord(partial, 28), partial)
  assert.equal(editWord(partial, -1), partial)
})
const source = (file: string) => readFileSync(new URL('../' + file, import.meta.url), 'utf8')
const android = 'android/app/src/main/java/com/xavuo/testnet/'
test('entry uses a private keypad and capture guards on both word screens', () => {
  const fields = source('src/backup.tsx')
  assert.doesNotMatch(fields, /TextInput|<Input|Clipboard|AsyncStorage|console\./)
  assert.match(fields, /useWordPrivacy\(t\)/)
  assert.match(source('src/WordGuide.tsx'), /useWordPrivacy\(t\)/)
  assert.match(
    source(android + 'MainActivity.kt'),
    /window.addFlags\(android.view.WindowManager.LayoutParams.FLAG_SECURE\)/
  )
  const scene = source('ios/Xavuo/SceneDelegate.swift')
  assert.match(scene, /sceneCaptureState/)
  assert.match(scene, /userDidTakeScreenshotNotification/)
})
test('reset is gated by explicit confirmation, device ownership and the same stored profile', () => {
  const ui = source('src/ResetScreen.tsx')
  assert.match(ui, /if \(!matches \|\| busy\) return/)
  assert.match(ui, /style: 'destructive', onPress: reset/)
  const apple = source('ios/Xavuo/XavuoDevice.swift')
  const androidDevice = source(android + 'XavuoDevice.kt')
  assert.match(
    apple,
    /evaluatePolicy\(\.deviceOwnerAuthentication[\s\S]*guard ok else[\s\S]*savedProof\(\) == expected[\s\S]*removeItem\(at: path\)/
  )
  assert.match(
    androidDevice,
    /requestCode == 47022[\s\S]*resultCode != android.app.Activity.RESULT_OK[\s\S]*clearLocal\(expected\)/
  )
  assert.match(androidDevice, /check\(savedProof\(\) == expected\)[\s\S]*file.delete\(\)/)
  for (const src of [androidDevice, apple]) assert.match(src, /com.xavuo.testnet.cache.v3/)
})
