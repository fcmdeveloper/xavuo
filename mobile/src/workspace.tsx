import React, { useState, useContext } from 'react'
import { View, Alert } from 'react-native'
import { isValidClassicAddress } from 'ripple-address-codec'
import { type Profile, type Item } from './core'
import { Colors, Touch, Icon, Rise } from './motion'
import { Button, Input, T, row, spread, center } from './ui'
import type { Key } from './i18n'

export const tabs = ['messages', 'groups', 'notes', 'contacts'] as const
export type Tab = (typeof tabs)[number]
export type Tr = (key: Key) => string

export function Tabs({ tab, set, t }: { tab: Tab; set: (v: Tab) => void; t: Tr }) {
  const c = useContext(Colors)
  return (
    <View
      style={{
        ...row,
        justifyContent: 'space-around',
        gap: 0,
        borderTopWidth: 1,
        borderColor: c.surface,
        paddingVertical: 6,
      }}
    >
      {tabs.map((k) => {
        const active = tab === k
        const color = active ? c.accent : c.muted
        return (
          <View key={k} style={{ flex: 1 }}>
            <Touch label={t(k)} onPress={() => set(k)} selected={active} style={{ gap: 3 }}>
              <Rise
                key={String(active)}
                style={{
                  alignItems: 'center',
                  paddingHorizontal: 14,
                  paddingVertical: 4,
                  borderRadius: 16,
                  backgroundColor: active ? c.accent + '18' : 'transparent',
                }}
              >
                <Icon name={k} color={color} />
              </Rise>
              <T size={11} color={color} w={active ? 2 : 1} style={{ textAlign: 'center' }}>
                {t(k)}
              </T>
            </Touch>
          </View>
        )
      })}
    </View>
  )
}

type Props = { tab: Tab; profile: Profile; t: Tr; edit: (i: number) => void }
export function List({ tab, profile, t, edit, chat }: Props & { chat: () => void }) {
  const c = useContext(Colors),
    entries = profile[tab]
  return (
    <>
      <View style={spread}>
        <T size={32} w={2} style={{ flexShrink: 1 }}>
          {t(tab)}
        </T>
        <Touch
          label={t(`${tab}New`)}
          onPress={() => edit(-1)}
          style={{ borderRadius: 24, backgroundColor: c.accent }}
        >
          <Icon name="plus" color={c.onAccent} />
        </Touch>
      </View>
      {tab === 'messages' && (
        <>
          <Rise style={{ gap: 14, padding: 18, borderRadius: 20, backgroundColor: c.surface }}>
            <View style={row}>
              <Icon name="shield" color={c.accent} />
              <T color={c.accent} w={2}>
                XRPL Testnet
              </T>
            </View>
            <T color={c.muted} size={14}>
              {profile.pending ? t('pending') : profile.peers?.length ? t('syncHelp') : t('linkHelp')}
              {!!profile.letters?.length && ' · '+profile.letters.length}
            </T>
            <Button label={t('direct')} icon="go" onPress={chat} />
          </Rise>
          <T size={18} w={2}>
            {t('saved')}
          </T>
        </>
      )}
      {entries.length === 0 ? (
        <View style={center}>
          <View style={{ backgroundColor: c.surface, borderRadius: 32, padding: 22, marginBottom: 20 }}>
            <Icon name={tab} size={42} color={c.accent} />
          </View>
          <T size={20} w={2}>
            {t(`${tab}New`)}
          </T>
          <T color={c.muted} style={{ textAlign: 'center', maxWidth: 290, marginTop: 8, marginBottom: 24 }}>
            {t(`${tab}Hint`)}
          </T>
          <Button label={t(`${tab}New`)} onPress={() => edit(-1)} icon="plus" alt />
        </View>
      ) : (
        <>
          <T size={14} color={c.muted}>
            {t(`${tab}Hint`)}
          </T>
          {entries.map((item, i) => (
            <Rise key={i} delay={Math.min(i, 4) * 40}>
              <Touch
                label={item.title}
                onPress={() => edit(i)}
                style={{ ...row, padding: 16, borderRadius: 12, backgroundColor: c.surface }}
              >
                <Icon name={tab} color={c.accent} />
                <View style={{ flex: 1, gap: 4 }}>
                  <T w={2} limit={1}>
                    {item.title}
                  </T>
                  <T size={14} color={c.muted} limit={1}>
                    {item.body}
                  </T>
                </View>
              </Touch>
            </Rise>
          ))}
        </>
      )}
    </>
  )
}

export function Editor({
  tab,
  profile,
  t,
  index,
  commit,
  disabled,
}: Omit<Props, 'edit'> & {
  index: number
  commit: (items: Item[]) => void
  disabled: boolean
}) {
  const c = useContext(Colors),
    entries = profile[tab]
  const [title, name] = useState(entries[index]?.title ?? ''),
    [body, write] = useState(entries[index]?.body ?? '')
  const valid = tab !== 'contacts' || isValidClassicAddress(body.trim())
  const label = t(tab === 'messages' ? 'recipient' : tab === 'contacts' ? 'alias' : 'title')
  const detail = t(tab === 'contacts' ? 'address' : 'body')
  return (
    <>
      <T size={24} w={2}>
        {t(index < 0 ? `${tab}New` : tab)}
      </T>
      <T size={14} color={c.muted}>
        {t(`${tab}Hint`)}
      </T>
      <Input
        value={title}
        onChangeText={name}
        placeholder={label}
        accessibilityLabel={label}
        maxLength={80}
      />
      <Input
        value={body}
        onChangeText={write}
        placeholder={detail}
        accessibilityLabel={detail}
        multiline
        maxLength={5000}
      />
      {!valid && !!body && <T>{t('invalidAddress')}</T>}
      <Button
        label={t('save')}
        disabled={disabled || !valid || !title.trim() || !body.trim()}
        icon="check"
        onPress={() => {
          const item = { title: title.trim(), body: body.trim() }
          commit(index < 0 ? [item, ...entries] : entries.map((v, i) => (i === index ? item : v)))
        }}
      />
      {index >= 0 && (
        <Button
          label={t('remove')}
          disabled={disabled}
          alt
          icon="trash"
          onPress={() =>
            Alert.alert(t('confirm'), undefined, [
              { text: t('cancel'), style: 'cancel' },
              {
                text: t('remove'),
                style: 'destructive',
                onPress: () => commit(entries.filter((_, i) => i !== index)),
              },
            ])
          }
        />
      )}
    </>
  )
}
