import { ChatCanvas } from './chatStyle'
import React, { useContext, useState } from 'react'
import { View, FlatList, Keyboard, ScrollView } from 'react-native'
import { Colors, Touch, Icon, Rise, Reduced } from './motion'
import { T, row } from './ui'
import { Bubble, type Entry } from './bubble'
import { Composer } from './composer'
import { useTimeline } from './useTimeline'
import { canPost, publication, spacePayload, type Link, type Role, type Channel } from './groups'
import type { Tr } from './workspace'
import type { Key } from './i18n'
import { short } from './social'

type Route = { to: string; link: Link }
type Props = {
  account: string
  channel: Channel
  role: Role | 'owner'
  t: Tr
  person: (address: string) => string
  messages: Entry[]
  routes: Route[]
  empty: Key
  configure: () => void
  text: string
  compose: (value: string) => void
  publish: (route: Route) => void
  busy: boolean
  canSend: boolean
  pull?: React.ReactElement
  status: React.ReactNode
}

export function GroupThread({
  account,
  channel,
  role,
  t,
  person,
  messages,
  routes,
  empty,
  configure,
  text,
  compose,
  publish,
  busy,
  canSend,
  pull,
  status,
}: Props) {
  const c = useContext(Colors)
  const reduced = useContext(Reduced)
  const { props, end, away } = useTimeline<Entry>()
  const [picking, pick] = useState(false)
  const only = routes.length === 1 ? routes[0] : undefined
  const writable = canPost(role, channel.mode)
  const trimmed = text.trim()
  let fits = true
  if (trimmed && routes.length) {
    try {
      spacePayload(publication(routes[0].link, channel.name, trimmed))
    } catch {
      fits = false
    }
  }
  const ready = canSend && fits && !!trimmed && routes.length > 0
  function send(route: Route) {
    if (!ready) return
    pick(false)
    publish(route)
  }
  function choose() {
    Keyboard.dismiss()
    pick(true)
  }
  return (
    <>
      <ChatCanvas>
        <FlatList
          {...props}
          style={{ flex: 1 }}
          data={messages}
          keyExtractor={(entry) => entry.hash}
          refreshControl={pull}
          renderItem={({ item, index }) => {
            const own = item.to !== account
            return (
              <Bubble
                item={item}
                account={account}
                t={t}
                sending={busy}
                caption={own ? '→ ' + person(item.to) : 'from' in item ? person(item.from) : ''}
                animate={index === messages.length - 1}
              />
            )
          }}
          ListHeaderComponent={
            <View style={{ alignItems: 'center', paddingVertical: 20, gap: 8 }}>
              {!messages.length && (
                <>
                  <Icon name={channel.mode === 'news' ? 'shield' : 'messages'} size={34} color={c.accent} />
                  <T w={2} size={20}>
                    # {channel.name}
                  </T>
                  <T color={c.muted} size={14}>
                    {t('gNoPosts')}
                  </T>
                </>
              )}
            </View>
          }
        />
      </ChatCanvas>
      {away && (
        <Touch
          label={t('newMessages')}
          onPress={() => end(!reduced)}
          style={{ alignSelf: 'center', borderRadius: 24, backgroundColor: c.surface }}
        >
          <View style={{ transform: [{ rotate: '90deg' }] }}>
            <Icon name="go" color={c.accent} />
          </View>
        </Touch>
      )}
      <View
        style={{
          borderTopWidth: 1,
          borderColor: c.surface,
          paddingHorizontal: 16,
          paddingVertical: 10,
          gap: 6,
        }}
      >
        {status}
        {!writable ? (
          <View style={{ ...row, paddingVertical: 8 }}>
            <Icon name="lock" color={c.muted} size={18} />
            <T color={c.muted} size={14} style={{ flex: 1 }}>
              {t(role === 'reader' ? 'gReaderOnly' : 'gAnnouncementsOnly')}
            </T>
          </View>
        ) : (
          <>
            {!routes.length && (
              <Touch
                label={t(empty)}
                onPress={configure}
                disabled={busy}
                style={{ ...row, justifyContent: 'flex-start' }}
              >
                <Icon name="groups" color={c.accent} size={18} />
                <T w={1} size={14} style={{ flex: 1 }} color={c.accent}>
                  {t(empty)}
                </T>
                <Icon name="go" color={c.accent} size={18} />
              </Touch>
            )}
            {picking && routes.length > 1 && !!trimmed && (
              <Rise style={{ maxHeight: 195 }}>
                <View style={row}>
                  <T w={2} style={{ flex: 1 }}>
                    {t('gPick')}
                  </T>
                  <Touch label={t('cancel')} onPress={() => pick(false)}>
                    <Icon name="close" />
                  </Touch>
                </View>
                <ScrollView keyboardShouldPersistTaps="handled">
                  {routes.map((route) => (
                    <Touch
                      key={route.to}
                      disabled={!ready}
                      label={person(route.to) + ' ' + short(route.to)}
                      style={{ ...row, justifyContent: 'flex-start' }}
                      onPress={() => send(route)}
                    >
                      <Icon name="contacts" color={c.accent} />
                      <T w={1} limit={1} style={{ flex: 1 }}>
                        {person(route.to)}
                      </T>
                      <T size={12} color={c.muted}>
                        {short(route.to)}
                      </T>
                      <Icon name="go" color={c.accent} />
                    </Touch>
                  ))}
                </ScrollView>
              </Rise>
            )}
            {!fits && (
              <T size={13} color={c.accent}>
                {t('gTooBig')}
              </T>
            )}
            <Composer
              text={text}
              compose={compose}
              focus={(on) => {
                if (on) pick(false)
              }}
              limit={360}
              placeholder={t('body') + ' · #' + channel.name}
              label={only ? t('gSend') : t('gPick')}
              busy={busy}
              canSend={ready}
              publish={() => (only ? send(only) : choose())}
            />
            {!!routes.length && (
              <View style={{ ...row, gap: 6, paddingHorizontal: 4 }}>
                <Icon name="lock" color={c.muted} size={14} />
                <T size={12} color={c.muted} style={{ flex: 1 }} limit={1}>
                  {only ? t('gOnly') + ' ' + person(only.to) : t('gPick')}
                </T>
                <T color={c.muted} size={12}>
                  Testnet · 1 + ≤100 drops
                </T>
              </View>
            )}
          </>
        )}
      </View>
    </>
  )
}
