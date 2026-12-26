import { wordlist } from '@scure/bip39/wordlists/english.js'
import { validateMnemonic } from '@scure/bip39'
import type { Words } from './core.ts'
import { countFor } from './wordCheck.ts'

export type Entry = {
  values: string[]
  index: number
  prefix: string
  stage: 'input' | 'seed' | 'invalid' | 'done' | 'review'
}
export const emptyWords = { mnemonic: '', passphrase: '' }
const split = countFor('mnemonic')
const total = split + countFor('passphrase')
export const readyWords = (w: Words) =>
  w.mnemonic.split(' ').length === split &&
  w.passphrase.split(' ').length === total - split &&
  validateMnemonic(w.mnemonic, wordlist) &&
  validateMnemonic(w.passphrase, wordlist) &&
  !(' ' + w.mnemonic + ' ').includes(' ' + w.passphrase + ' ')

export function beginEntry(words: Words): Entry {
  return readyWords(words)
    ? {
        values: (words.mnemonic + ' ' + words.passphrase).split(' '),
        index: total - 1,
        prefix: '',
        stage: 'done',
      }
    : { values: [], index: 0, prefix: '', stage: 'input' }
}
export function suggestions(prefix: string) {
  if (!/^[a-z]{2,8}$/.test(prefix)) return []
  return wordlist.filter((word) => word.startsWith(prefix)).slice(0, 3)
}
export function editWord(s: Entry, index: number): Entry {
  if (!Number.isInteger(index) || index < 0 || index >= s.values.length) return s
  return { ...s, index, prefix: s.values[index], stage: 'input' }
}
export function continueEntry(values: string[], passStarted: boolean): Entry {
  const n = values.length
  const at = (index: number, stage: Entry['stage']): Entry => ({ values, index, prefix: '', stage })
  if (n < split) return at(n, 'input')
  if (!validateMnemonic(values.slice(0, split).join(' '), wordlist)) return at(split - 1, 'invalid')
  if (n === split && !passStarted) return at(split - 1, 'seed')
  if (n < total) return at(n, 'input')
  const last = at(total - 1, 'done')
  return completed(last) ? last : at(total - 1, 'invalid')
}
export function chooseWord(s: Entry, word: string): Entry {
  if (s.stage !== 'input' || !suggestions(s.prefix).includes(word)) return s
  const values = s.values.slice()
  values[s.index] = word
  return continueEntry(values, s.index >= split)
}
export function completed(s: Entry, seedOnly = false): Words | undefined {
  if (seedOnly) {
    const mnemonic = s.values.join(' ')
    if (s.stage === 'seed' && s.values.length === split && validateMnemonic(mnemonic, wordlist))
      return { mnemonic, passphrase: '' }
    return
  }
  if (s.stage !== 'done') return
  const w = { mnemonic: s.values.slice(0, split).join(' '), passphrase: s.values.slice(split).join(' ') }
  if (readyWords(w)) return w
}
