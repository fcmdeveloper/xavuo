import React, { useContext, useRef, useState } from 'react'
import { Pressable, View, Text } from 'react-native'
import type { Words } from './core'
import { Colors, Icon, Touch, font } from './motion'
import type { Tr } from './workspace'
import { Button, T, row, spread } from './ui'
import { toneColor } from './dialog'
import { useWordPrivacy } from './wordPrivacy'
import {
  beginEntry,
  chooseWord,
  completed,
  continueEntry,
  editWord,
  emptyWords,
  suggestions,
  type Entry,
} from './recoveryWords'
export { readyWords } from './recoveryWords'

export function BackupFields({
  words,
  change,
  t,
  busy,
}: {
  words: Words
  change: (w: Words) => void
  t: Tr
  busy: boolean
}) {
  const c = useContext(Colors)
  const [s, set] = useState(() => beginEntry(words))
  const current = useRef(s)
  const ready = useWordPrivacy(t)
  if (!ready) return <T>{t('stopCapture')}</T>
  const { index, prefix, stage, values } = s
  const seed = index < 24,
    number = seed ? index + 1 : index - 23
  const choices = suggestions(prefix)
  function update(next: Entry) {
    if (busy || next === current.current) return
    current.current = next
    set(next)
    const result = completed(next)
    if (result) change(result)
    else if (words.mnemonic) change(emptyWords)
  }
  function review() {
    update({ ...s, stage: 'review', prefix: '' })
  }
  const reviewButton = (
    <Touch label={t('reviewWords')} disabled={busy} onPress={review}>
      <T color={c.accent} w={1} size={14}>
        {t('reviewWords')}
      </T>
    </Touch>
  )
  if (stage === 'done' || stage === 'seed') {
    return (
      <View style={{ gap: 8 }}>
        <View style={{ ...row, backgroundColor: c.surface, borderRadius: 18, padding: 16 }}>
          <Icon name="check" color={c.accent} />
          <T w={2} style={{ flex: 1 }}>
            {t(stage === 'seed' ? 'seedComplete' : 'phrasesChecked')}
          </T>
        </View>
        {stage === 'seed' && (
          <Button
            label={t('enterPass')}
            icon="go"
            disabled={busy}
            onPress={() => update(continueEntry(values, true))}
          />
        )}
        {reviewButton}
      </View>
    )
  }
  if (stage === 'invalid' || stage === 'review') {
    return (
      <View style={{ gap: 12 }}>
        {stage === 'invalid' && (
          <T w={2} color={toneColor(c, 'warning')}>
            {t(seed ? 'seed' : 'pass')} · {t('invalidPhrase')}
          </T>
        )}
        <T color={c.muted}>{t('reviewIndex')}</T>
        {[0, 24].map(
          (start) =>
            values.length > start && (
              <View key={start} style={{ gap: 8 }}>
                <T w={2}>{t(start ? 'pass' : 'seed')}</T>
                <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
                  {values.slice(start, start ? 36 : 24).map((_, i) => (
                    <Touch
                      key={i}
                      label={t('wordNumber') + ' ' + (i + 1)}
                      disabled={busy}
                      style={{ backgroundColor: c.surface, borderRadius: 14 }}
                      onPress={() => update(editWord(s, start + i))}
                    >
                      <T w={2}>{i + 1}</T>
                    </Touch>
                  ))}
                </View>
              </View>
            )
        )}
        {stage === 'review' && (
          <Button
            alt
            label={t('back')}
            disabled={busy}
            onPress={() => update(continueEntry(values, !seed))}
          />
        )}
      </View>
    )
  }
  const bad = prefix.length >= 2 && !choices.length
  function letter(key?: string) {
    const active = current.current
    if (active.stage !== 'input' || active.index !== index) return
    const prefix = key ? (active.prefix + key).slice(0, 8) : active.prefix.slice(0, -1)
    update({ ...active, prefix })
  }
  return (
    <View style={{ gap: 10 }}>
      <View style={spread}>
        <T w={2} style={{ flex: 1 }}>
          {t(seed ? 'seed' : 'pass')}
        </T>
        <T w={2} color={c.accent}>
          {number} / {seed ? 24 : 12}
        </T>
      </View>
      <View style={{ height: 5, borderRadius: 4, backgroundColor: c.surface }}>
        <View
          style={{
            height: 5,
            borderRadius: 4,
            width: (((number - 1) / (seed ? 24 : 12)) * 100 + '%') as `${number}%`,
            backgroundColor: c.accent,
          }}
        />
      </View>
      <T size={14} color={bad ? toneColor(c, 'warning') : c.muted}>
        {t(bad ? 'unknownWord' : 'wordGuide')}
      </T>
      <View
        style={{ ...row, backgroundColor: c.surface, borderRadius: 16, paddingHorizontal: 10, minHeight: 56 }}
      >
        <T size={14} color={c.muted}>
          {t('wordNumber')} {number}
        </T>
        <T size={21} w={2} style={{ flex: 1, textAlign: 'center' }}>
          {prefix || '—'}
        </T>
        <Touch label={t('erase')} disabled={!prefix || busy} onPress={() => letter()}>
          <Icon name="back" />
        </Touch>
      </View>
      <View style={{ ...row, minHeight: 48, gap: 6 }} key={index}>
        {choices.map((word, i) => (
          <Pressable
            key={i}
            disabled={busy}
            accessibilityRole="button"
            accessibilityLabel={word}
            style={({ pressed }) => ({
              backgroundColor: c.accent,
              flex: 1,
              minHeight: 48,
              alignItems: 'center',
              justifyContent: 'center',
              borderRadius: 14,
              opacity: pressed ? 0.7 : 1,
              paddingHorizontal: 4,
            })}
            onPress={() => {
              if (current.current === s) update(chooseWord(s, word))
            }}
          >
            <Text
              adjustsFontSizeToFit
              numberOfLines={1}
              style={{ fontFamily: font[2], color: c.onAccent, fontSize: 17 }}
            >
              {word}
            </Text>
          </Pressable>
        ))}
      </View>
      <View style={{ gap: 5, marginHorizontal: -10 }}>
        {['qwertyuiop', 'asdfghjkl', 'zxcvbnm'].map((line, i) => (
          <View key={i} style={{ ...row, gap: 3, paddingHorizontal: i === 2 ? 26 : i * 10 }}>
            {Array.from(line, (k) => (
              <Pressable
                key={k}
                accessibilityRole="button"
                accessibilityLabel={k}
                disabled={busy || prefix.length >= 8}
                onPress={() => letter(k)}
                style={({ pressed }) => ({
                  flex: 1,
                  minHeight: 48,
                  borderRadius: 8,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: pressed ? c.accent : c.surface,
                })}
              >
                {({ pressed }) => (
                  <Text
                    maxFontSizeMultiplier={1.4}
                    style={{ fontFamily: font[1], color: pressed ? c.onAccent : c.text, fontSize: 19 }}
                  >
                    {k}
                  </Text>
                )}
              </Pressable>
            ))}
          </View>
        ))}
      </View>
      {values.length > 0 && (
        <View style={spread}>
          <Touch
            label={t('previousWord')}
            disabled={busy || index === 0}
            onPress={() => update(editWord(s, index - 1))}
          >
            <T size={14}>{t('previousWord')}</T>
          </Touch>
          {reviewButton}
        </View>
      )}
    </View>
  )
}
