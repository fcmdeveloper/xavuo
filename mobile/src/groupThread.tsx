import { channelKey } from './unread'
import { LatestButton, ChatCanvas } from './chatStyle'
import React, { useContext, useEffect } from 'react'
import { View, FlatList } from 'react-native'
import { Colors, Touch, Icon, Reduced } from './motion'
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
  menu: import('./messageMenu').MessageMenu
  space: { owner: string; id: string }
  account: string
  channel: Channel
  role: Role | 'owner'
  t: Tr
  person: (address: string) => string
  count: number
  messages: Entry[]
  routes: Route[]
  empty?: Key
  configure: () => void
  text: string
  compose: (value: string) => void
  publish: () => void
  visible: (topic?: string) => void
  busy: boolean
  canSend: boolean
  pull?: React.ReactElement
  status: React.ReactNode
}

export function GroupThread({
  menu,
  account,
  space,
  channel,
  role,
  t,
  person,
  count,
  messages,
  routes,
  empty,
  configure,
  text,
  compose,
  publish,
  visible,
  busy,
  canSend,
  pull,
  status,
}: Props) {
  const c = useContext(Colors)
  const reduced = useContext(Reduced)
  const topic = channelKey(space, channel.name)
  const { props, end, away } = useTimeline<Entry>(topic)
  useEffect(() => {
    if (!topic || away) return
    visible(topic)
    return () => visible()
  }, [visible, topic, away])
  const writable = canPost(role, channel.mode)
  const trimmed = text.trim()
  let fits = true
  if (trimmed && routes.length) {
    try {
      spacePayload(publication(routes[0].link, channel.name, trimmed, '0'.repeat(32)))
    } catch {
      fits = false
    }
  }
  const ready = canSend && fits && !!trimmed && routes.length > 0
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
                {...menu(item)}
                item={item}
                account={account}
                t={t}
                sending={busy}
                caption={own ? t('gYou') : 'from' in item ? person(item.from) : ''}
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
        {away && <LatestButton count={count} t={t} jump={() => end(!reduced)} />}
      </ChatCanvas>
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
            {!routes.length && empty && (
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
            {!fits && (
              <T size={13} color={c.accent}>
                {t('gTooBig')}
              </T>
            )}
            <Composer
              text={text}
              compose={compose}
              limit={360}
              placeholder={t('body') + ' · #' + channel.name}
              label={t('gSend')}
              busy={busy}
              canSend={ready}
              focus={(on) => {
                if (on) end(!reduced)
              }}
              publish={() => {
                end(!reduced)
                publish()
              }}
            />
            {!!routes.length && (
              <View style={{ ...row, gap: 6, paddingHorizontal: 4 }}>
                <Icon name="lock" color={c.muted} size={14} />
                <T size={12} color={c.muted} style={{ flex: 1 }} limit={1}>
                  {t('gRecipients') + ' · ' + routes.length}
                </T>
                <T color={c.muted} size={12}>
                  Testnet · ≤{101 * routes.length} drops
                </T>
              </View>
            )}
          </>
        )}
      </View>
    </>
  )
}
