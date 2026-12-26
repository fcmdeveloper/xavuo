import React, { useContext, useLayoutEffect, useRef, useState } from 'react'
import { View, Text, useWindowDimensions } from 'react-native'
import { Button, T, row, spread } from './ui'
import { Colors, Icon, Rise, Touch, font } from './motion'
import { DialogContext, toneColor } from './dialog'
import { countFor, currentWord, forward, previousWord, startWords } from './wordCheck'
import type { Words } from './core'
import type { Tr } from './workspace'
import type { Realm } from './realms'

export function RecoveryGuide({ t }: { t: Tr }) {
  const c = useContext(Colors)
  return (
    <View style={{ gap: 14, backgroundColor: c.surface, borderRadius: 20, padding: 18 }}>
      <T size={20} w={2}>
        {t('recoveryTitle')}
      </T>
      {(['seed', 'pass'] as const).map((part, i) => (
        <View key={part} style={{ gap: 6 }}>
          <View style={row}>
            <Icon name={i ? 'lock' : 'shield'} color={c.accent} size={20} />
            <T w={2} color={c.accent} style={{ flex: 1 }}>
              {t(part)}
            </T>
          </View>
          <T size={15}>{t(i ? 'passRole' : 'seedRole')}</T>
        </View>
      ))}
      <View style={{ height: 1, backgroundColor: c.muted + '48' }} />
      <T size={15}>{t('bothRoles')}</T>
      <T size={14} color={c.muted}>
        {t('pinRole')}
      </T>
    </View>
  )
}

type Props = {
  t: Tr
  words: Words
  quiz: string[][]
  network: Realm
  busy: boolean
  backRef: React.MutableRefObject<(() => boolean) | undefined>
  cancel: () => void
  finish: () => void
}
export function WordGuide({ t, words, quiz, network, busy, backRef, cancel, finish }: Props) {
  const c = useContext(Colors),
    dialog = useContext(DialogContext)
  const [step, move] = useState(startWords)
  const [miss, setMiss] = useState<number>()
  const { width, fontScale } = useWindowDimensions()
  const lastAction = useRef(0)
  const { phase, index, part } = step
  const phrase = part === 'mnemonic' ? 'seed' : 'pass'
  const writing = phase === 'write',
    checking = phase === 'check'
  const length = countFor(part),
    number = index + 1
  const caption = t(phrase)
  const small = width / fontScale < 330
  function exit() {
    dialog(t('cancelBackup'), t('discardBackup'), [
      { text: t('keepWriting'), style: 'cancel' },
      { text: t('discardWords'), style: 'destructive', onPress: cancel },
    ])
  }
  function back() {
    if (!busy) {
      const earlier = previousWord(step)
      if (earlier) {
        setMiss(undefined)
        move(earlier)
      } else exit()
    }
    return true
  }
  useLayoutEffect(() => {
    backRef.current = back
    return () => {
      backRef.current = undefined
    }
  })
  function next(option?: number) {
    if (busy || Date.now() - lastAction.current < 220) return
    const answer = option === undefined ? undefined : choices[option]
    const result = forward(words, step, answer)
    if (result === step) {
      setMiss(option)
      return
    }
    lastAction.current = Date.now()
    setMiss(undefined)
    move(result)
  }
  const choices = quiz[(part === 'mnemonic' ? 0 : 24) + index]
  const counter = number + ' / ' + length
  const position = t('wordNumber') + ' ' + number
  const success = phase === 'done'
  if (success || phase === 'between')
    return (
      <Rise style={{ gap: 20 }}>
        <T color={c.accent} w={2}>
          XRPL {network}
        </T>
        <View
          style={{ gap: 14, padding: 24, backgroundColor: c.surface, borderRadius: 22, alignItems: 'center' }}
        >
          <Icon name="check" color={c.accent} size={46} />
          <T size={24} w={2} style={{ textAlign: 'center' }}>
            {t(success ? 'backupComplete' : 'seedComplete')}
          </T>
          <T w={2} color={c.accent}>
            {t('seed')} ✓
          </T>
          {success && (
            <T w={2} color={c.accent}>
              {t('pass')} ✓
            </T>
          )}
        </View>
        <T>{t(success ? 'walletOffline' : 'separateSheet')}</T>
        <Button
          label={t(success ? 'next' : 'startPass')}
          icon="go"
          disabled={busy}
          onPress={success ? finish : () => next()}
        />
        <Touch disabled={busy} label={t('cancel')} onPress={exit}>
          <T color={c.muted}>{t('cancel')}</T>
        </Touch>
      </Rise>
    )
  return (
    <View style={{ gap: 16 }}>
      <View style={spread}>
        <T w={2} color={c.accent}>
          XRPL {network}
        </T>
        <Touch
          label={t('recoveryTitle')}
          onPress={() =>
            dialog(
              caption,
              t(phrase === 'seed' ? 'seedRole' : 'passRole') + '\n\n' + t('bothRoles'),
              [],
              'info'
            )
          }
        >
          <Icon name="info" color={c.accent} />
        </Touch>
      </View>
      <View style={{ gap: 6 }}>
        <T size={24} w={2}>
          {caption}
        </T>
        <T size={15} color={c.muted}>
          {t(writing ? 'writeInOrder' : 'checkInOrder')}
        </T>
      </View>
      <View style={{ backgroundColor: c.surface, padding: 18, borderRadius: 20, gap: 14 }}>
        <View style={spread}>
          <T w={2} color={c.accent} style={{ flexShrink: 1 }}>
            {t(writing ? 'writeStage' : 'checkStage')}
          </T>
          <T w={2}>{counter}</T>
        </View>
        <View style={{ gap: 5 }} accessible={false}>
          {Array.from({ length: length / 12 }, (_, r) => (
            <View key={r} style={{ ...row, gap: 4 }}>
              {Array.from({ length: 12 }, (_, i) => {
                const n = r * 12 + i
                return (
                  <View
                    key={i}
                    style={{
                      height: 6,
                      flex: 1,
                      borderRadius: 4,
                      backgroundColor: n < index ? c.accent : n === index ? c.text : c.muted + '44',
                    }}
                  />
                )
              })}
            </View>
          ))}
        </View>
        <Rise
          key={phase + index}
          style={{ minHeight: writing ? 112 : 54, justifyContent: 'center', alignItems: 'center', gap: 4 }}
        >
          <T size={writing ? 15 : 22} color={writing ? c.muted : c.text} w={2}>
            {position}
          </T>
          {writing && (
            <Text
              selectable={false}
              numberOfLines={1}
              adjustsFontSizeToFit
              style={{ color: c.text, fontSize: 36, fontFamily: font[2], textAlign: 'center', width: '100%' }}
            >
              {currentWord(words, step)}
            </Text>
          )}
        </Rise>
      </View>
      {checking ? (
        <View style={{ gap: 8 }}>
          <View
            key={part + index}
            style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 10 }}
          >
            {choices.map((option, i) => {
              const wrong = miss === i
              const ink = wrong ? toneColor(c, 'danger') : c.accent
              return (
                <View key={i} style={{ width: small ? '100%' : '48.5%' }}>
                  <Touch
                    label={option}
                    disabled={busy}
                    onPress={() => next(i)}
                    style={{
                      borderRadius: 14,
                      borderWidth: 1.5,
                      borderColor: ink,
                      backgroundColor: wrong ? ink + '14' : c.surface,
                      paddingHorizontal: 6,
                      minHeight: 58,
                    }}
                  >
                    <T size={17} w={2} color={ink}>
                      {option}
                    </T>
                  </Touch>
                </View>
              )
            })}
          </View>
          {miss !== undefined && (
            <View accessibilityLiveRegion="polite" style={row}>
              <Icon name="warning" size={18} color={toneColor(c, 'danger')} />
              <T size={14} style={{ flex: 1 }} color={toneColor(c, 'danger')}>
                {t('wordMismatch')}
              </T>
            </View>
          )}
          <Button alt label={t('reviewPhrase')} icon="back" onPress={back} disabled={busy} />
        </View>
      ) : (
        <>
          <View style={row}>
            <View style={{ flex: 1 }}>
              <Button
                alt
                icon="back"
                disabled={busy || index === 0}
                label={t('previousWord')}
                onPress={back}
              />
            </View>
            <View style={{ flex: 1.6 }}>
              <Button
                icon={number === length ? 'check' : 'go'}
                label={t(number === length ? 'written' : 'nextWord')}
                onPress={() => next()}
                disabled={busy}
              />
            </View>
          </View>
          <T size={14} color={c.muted} style={{ textAlign: 'center' }}>
            {t('offline')}
          </T>
        </>
      )}
      <Touch label={t('cancel')} disabled={busy} onPress={exit}>
        <T color={c.muted}>{t('cancel')}</T>
      </Touch>
    </View>
  )
}
