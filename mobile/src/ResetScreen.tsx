import React, { useContext, useState } from 'react'
import { View } from 'react-native'
import { Colors, Icon, Touch } from './motion'
import { DialogContext, toneColor } from './dialog'
import { T, Input, Button, row } from './ui'
import type { Tr } from './workspace'

export function ResetScreen({
  t,
  busy,
  cancel,
  reset,
}: {
  t: Tr
  busy: boolean
  cancel: () => void
  reset: () => void
}) {
  const c = useContext(Colors),
    dialog = useContext(DialogContext)
  const [text, write] = useState('')
  const matches = text.trim().toUpperCase() === t('resetCode')
  const danger = toneColor(c, 'danger')
  function ask() {
    if (!matches || busy) return
    write('')
    dialog(t('eraseFinal'), t('resetRisk'), [
      { text: t('cancel'), style: 'cancel' },
      { text: t('eraseLocal'), style: 'destructive', onPress: reset },
    ])
  }
  return (
    <>
      <T w={2} size={24}>
        {t('forgotPin')}
      </T>
      <T>{t('resetHelp')}</T>
      <View style={{ padding: 18, gap: 10, backgroundColor: danger + '12', borderRadius: 18 }}>
        <View style={row}>
          <Icon name="warning" color={danger} />
          <T color={danger} w={2}>
            {t('eraseLocal')}
          </T>
        </View>
        <T>{t('resetRisk')}</T>
      </View>
      <T w={1}>{t('resetType')}</T>
      <Input
        accessibilityLabel={t('resetType')}
        value={text}
        onChangeText={write}
        editable={!busy}
        maxLength={16}
      />
      <Touch
        disabled={busy || !matches}
        label={t('eraseLocal')}
        onPress={ask}
        style={{ backgroundColor: c.surface, borderRadius: 16, padding: 12 }}
      >
        <T w={2} color={matches ? danger : c.muted}>
          {t('eraseLocal')}
        </T>
      </Touch>
      <Button alt label={t('cancel')} disabled={busy} onPress={cancel} />
    </>
  )
}
