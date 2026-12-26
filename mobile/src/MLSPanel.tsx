import React, { useState, useContext } from 'react'
import { View, ScrollView, Keyboard } from 'react-native'
import { T, Button, Input, row } from './ui'
import { Colors, Touch, Icon } from './motion'
import { runMLS, entropy } from './device'
import { archive, enroll, propose, room, restoreHistory } from './epochs'
import type { Tr } from './workspace'
import type { Space } from './groups'
import type { Profile } from './core'
import type { Key } from './i18n'
import type { Active, Save } from './transport'
import { short } from './social'
import { DialogContext } from './dialog'
type Job = (task: (active: Active, save: Save, p: Profile) => Promise<void>, err: Key) => void
export function MLSPanel({ p, s, t, busy, run }: { p: Profile; s: Space; t: Tr; busy: boolean; run: Job }) {
  const r = room(p, s),
    owner = p.account === s.owner,
    c = useContext(Colors)
  const [expanded, toggle] = useState(false),
    [input, write] = useState(''),
    [backup, set] = useState(''),
    [read, view] = useState(false)
  const show = useContext(DialogContext)
  function act(k: 'mlsOffer' | 'mlsEnable' | 'mlsRotate' | 'mlsBackup' | 'mlsRestore') {
    Keyboard.dismiss()
    function perform() {
      run(async (active, save, current) => {
        if (k === 'mlsBackup') {
          const code = await archive(current, s, entropy)
          if (active()) set(code)
          return
        }
        const next =
          k === 'mlsRestore'
            ? restoreHistory(current, s, input.trim())
            : k === 'mlsOffer'
              ? await propose(current, s, runMLS)
              : await enroll(current, s, input, runMLS, entropy, k === 'mlsRotate')
        if (!active()) return
        await save(next)
        if (active()) {
          write('')
          set('')
          if (k === 'mlsRestore') view(true)
        }
      }, 'mlsProblem')
    }
    if ((r.live && (k === 'mlsEnable' || k === 'mlsRotate')) || (k === 'mlsOffer' && r.pending))
      show(t(k), t('mlsReplace'), [
        { text: t('cancel'), style: 'cancel' },
        { text: t(k), onPress: perform },
      ])
    else perform()
  }
  const button = (k: Parameters<typeof act>[0], needs = false) => (
    <Button alt label={t(k)} disabled={busy || (needs && !input.trim())} onPress={() => act(k)} />
  )
  return (
    <View style={{ gap: 10, backgroundColor: c.surface, padding: 12, borderRadius: 18 }}>
      <Touch
        label={t('mlsKeys')}
        style={row}
        onPress={() => {
          toggle(!expanded)
          set('')
          write('')
          view(false)
        }}
      >
        <Icon name="shield" color={c.accent} />
        <T w={2} style={{ flex: 1 }}>
          {t('mlsKeys')}
          {r.live ? ' · ' + t('mlsEpoch') + ' ' + r.live.epoch : ''}
        </T>
        <Icon name={expanded ? 'close' : 'go'} />
      </Touch>
      {expanded && (
        <>
          <T size={14}>{t(owner ? 'mlsOwner' : 'mlsMember')}</T>
          <T size={13} color={c.muted}>
            {t('mlsScope')}
          </T>
          {!owner && button('mlsOffer')}
          {r.out && (
            <>
              <T w={2}>{t(owner ? 'mlsToGroup' : 'mlsToOwner')}</T>
              <ScrollView nestedScrollEnabled style={{ maxHeight: 115 }}>
                <T select size={12}>
                  {r.out}
                </T>
              </ScrollView>
            </>
          )}
          <Input
            multiline
            scrollEnabled
            accessibilityLabel={t('mlsPaste')}
            placeholder={t('mlsPaste')}
            value={input}
            onChangeText={write}
            style={{ maxHeight: 125 }}
          />
          {button('mlsEnable', true)}
          {r.live && button('mlsRotate', !owner)}
          <T size={14} color={c.muted}>
            {t('mlsLocal')}
          </T>
          {r.history && button('mlsBackup')}
          {backup && (
            <>
              <T w={2}>{t('mlsBackup')}</T>
              <ScrollView nestedScrollEnabled style={{ maxHeight: 115 }}>
                <T select size={12}>
                  {backup}
                </T>
              </ScrollView>
            </>
          )}
          {button('mlsRestore', true)}
          {r.history && (
            <Touch label={t('mlsHistory')} onPress={() => view(!read)}>
              <T color={c.accent}>{t('mlsHistory')}</T>
            </Touch>
          )}
          {read &&
            Object.entries(r.history ?? {}).map(([id, h]) => (
              <View key={id} style={{ gap: 6 }}>
                <T w={2}>
                  {t('mlsEpoch')} {id.split('.')[1]} · {id.slice(0, 6)} · {Object.keys(h.messages).length}
                </T>
                {Object.entries(h.messages).map(([key, m]) => (
                  <View key={key}>
                    <T size={12} color={c.muted}>
                      # {m.channel} · {short(m.from)}
                    </T>
                    <T>{m.text}</T>
                  </View>
                ))}
              </View>
            ))}
        </>
      )}
    </View>
  )
}
