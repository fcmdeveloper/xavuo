import { wordlist } from '@scure/bip39/wordlists/english.js'
import type { Words } from './core.ts'

export type WordStep = {
  part: keyof Words
  phase: 'write' | 'check' | 'between' | 'done'
  index: number
}
export const startWords: WordStep = { part: 'mnemonic', phase: 'write', index: 0 }
export const countFor = (part: keyof Words) => (part === 'mnemonic' ? 24 : 12)

// Randomness for the quiz is independent of the wallet. Keep the same choices
// on retries and never include another backup word as a distractor.
export async function prepareQuiz(words: Words, random: () => Promise<Uint8Array>) {
  const seed = words.mnemonic.split(' '),
    pass = words.passphrase.split(' ')
  if (seed.length !== 24 || pass.length !== 12) throw Error('Invalid phrase lengths')
  const all = [...seed, ...pass]
  const excluded = new Set(all)
  const quiz: string[][] = []
  while (quiz.length < 36) {
    const bytes = await random()
    try {
      if (bytes.length !== 48) throw Error('Invalid quiz entropy')
      for (let offset = 0; offset < 48; offset += 8) {
        const options: string[] = []
        for (let j = 0; j < 3; j++) {
          const i = offset + j * 2
          let index = ((bytes[i] << 8) | bytes[i + 1]) % wordlist.length
          while (excluded.has(wordlist[index]) || options.includes(wordlist[index]))
            index = (index + 1) % wordlist.length
          options.push(wordlist[index])
        }
        options.splice(bytes[offset + 6] % 4, 0, all[quiz.length])
        quiz.push(options)
      }
    } finally {
      bytes.fill(0)
    }
  }
  return quiz
}
export function currentWord(words: Words, step: WordStep) {
  return words[step.part].split(' ')[step.index]
}
export function forward(words: Words, step: WordStep, answer?: string): WordStep {
  const { phase, part, index } = step
  if (phase === 'done') return step
  if (phase === 'between') return { part: 'passphrase', index: 0, phase: 'write' }
  if (phase === 'check' && (!answer || answer !== currentWord(words, step))) return step
  if (index + 1 < countFor(part)) return { ...step, index: index + 1 }
  if (phase === 'write') return { part, index: 0, phase: 'check' }
  return { ...step, phase: part === 'mnemonic' ? 'between' : 'done' }
}
export function previousWord(step: WordStep): WordStep | undefined {
  if (step.phase === 'check') return { ...step, phase: 'write', index: 0 }
  if (step.phase === 'between' || step.phase === 'done') return { ...step, phase: 'check' }
  if (step.index > 0) return { ...step, index: step.index - 1 }
  if (step.part === 'passphrase') return { part: 'mnemonic', phase: 'between', index: 23 }
}
