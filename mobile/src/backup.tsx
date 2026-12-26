import React, { useContext } from 'react'
import { View } from 'react-native'
import type { Words } from './core'
import { Colors } from './motion'
import type { Tr } from './workspace'
import { Input, T, spread } from './ui'

const count = (value: string) => (value.trim() ? value.trim().split(/\s+/).length : 0)
export const readyWords = (w: Words) => count(w.mnemonic) === 24 && count(w.passphrase) === 12

export function BackupFields({ words, change, t }: { words: Words; change: (w: Words) => void; t: Tr }) {
  const c = useContext(Colors)
  return (
    <>
      <T color={c.muted} size={14}>
        {t('wordGuide')}
      </T>
      {(['mnemonic', 'passphrase'] as const).map((k, i) => {
        const n = count(words[k]),
          goal = i ? 12 : 24,
          label = t(i ? 'pass' : 'seed')
        return (
          <View key={k} style={{ gap: 8 }}>
            <View style={spread}>
              <T w={2} size={14} style={{ flexShrink: 1 }}>
                {label}
              </T>
              <T w={2} color={n === goal ? c.accent : c.muted} size={14}>
                {n} / {goal}
              </T>
            </View>
            <Input
              accessibilityLabel={label}
              value={words[k]}
              onChangeText={(value) => change({ ...words, [k]: value })}
              placeholder={t(i ? 'secondWords' : 'firstWords')}
              maxLength={512}
              multiline
            />
          </View>
        )
      })}
    </>
  )
}
