import React, { useState, useContext } from 'react'
import { View } from 'react-native'
import { Authorization } from './Authorization'
import { Button, Input, T, row } from './ui'
import { Colors, Icon } from './motion'
import { toneColor } from './dialog'
import { instantPermit, usedToday } from './instant'
import { xrp } from './cost'
import type { Profile } from './core'
import type { Tr } from './workspace'

export function InstantSettings({
  target,
  t,
  busy,
  bio,
  enable,
  disable,
}: {
  target: Profile
  t: Tr
  busy: boolean
  bio: boolean
  enable: (code: string, limit: number | null) => void
  disable: () => void
}) {
  const c = useContext(Colors)
  const permit = instantPermit(target)
  const [value, setValue] = useState('')
  const [editing, edit] = useState(false)
  const limit = value === '' ? null : Number(value)
  const valid = limit === null || /^[1-9][0-9]{0,5}$/.test(value)
  const used = usedToday(target)
  return (
    <View style={{ gap: 14, borderRadius: 20, padding: 16, backgroundColor: c.surface }}>
      <View style={row}>
        <Icon name="messages" color={c.accent} />
        <T w={2} style={{ flex: 1 }}>
          {t('quick')}
        </T>
      </View>
      {permit ? (
        <>
          <T w={2}>
            {t('instantActive')} ·{' '}
            {permit.limit === null ? t('instantUnlimited') : permit.limit + ' ' + t('instantDay')}
          </T>
          <T size={14}>
            {t('instantUsed')} · {Number.isFinite(used) ? used : '—'}
          </T>
          <Button
            alt
            disabled={busy}
            label={t('instantOff')}
            onPress={() => {
              setValue('')
              edit(false)
              disable()
            }}
          />
        </>
      ) : editing ? (
        <>
          <T size={14} color={toneColor(c, 'warning')}>
            {t('instantRisk')}
          </T>
          <T w={1}>{t('instantLimit')}</T>
          <Input
            value={value}
            onChangeText={setValue}
            editable={!busy}
            keyboardType="number-pad"
            maxLength={6}
            placeholder={t('instantUnlimited')}
          />
          <T size={14}>
            {limit === null
              ? t('instantUnlimited')
              : valid
                ? t('feeCap') + ' · ' + xrp(101n * BigInt(limit)) + ' ' + t('instantDay')
                : t('invalid')}
          </T>
          <Authorization
            t={t}
            label={t('instantOn')}
            bio={bio}
            busy={busy}
            disabled={!valid}
            run={(code) => enable(code, limit)}
          />
          <Button alt label={t('cancel')} disabled={busy} onPress={() => edit(false)} />
        </>
      ) : (
        <Button alt label={t('instantSetup')} disabled={busy} onPress={() => edit(true)} />
      )}
    </View>
  )
}
