import { utf8 } from '@scure/base'
import { PollForm, PollCard } from './Poll'
import type { Poll } from './polls'
import type { Ballot } from './groups'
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
  locked: Set<string>
  openMLS: (hash: string) => void
  mls: boolean
  messages: Entry[]
  polls: Map<string, Poll>
  ballot: (body: string, v: Ballot) => void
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
  mls,
  locked,
  openMLS,
  messages,
  polls,
  ballot,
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
  const [creating, edit] = React.useState(false)
  const reduced = useContext(Reduced)
  const topic = channelKey(space, channel.name)
  const { props, end, away, items, ready: opened, older, more } = useTimeline<Entry>(topic, messages)
  const last = messages.at(-1)?.hash
  const prior = React.useRef(last)
  const arriving = last !== prior.current
  useEffect(() => {
    prior.current = last
  }, [last])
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
      if (mls && utf8.decode(JSON.stringify([channel.name, '0'.repeat(32), trimmed])).length > 130)
        fits = false
      spacePayload(publication(routes[0].link, channel.name, trimmed, '0'.repeat(32)))
    } catch {
      fits = false
    }
  }
  const ready = canSend && fits && !!trimmed && routes.length > 0
  if (creating && writable && routes.length)
    return (
      <PollForm
        link={routes[0].link}
        channel={channel.name}
        busy={!canSend}
        t={t}
        cancel={() => edit(false)}
        send={(body, v) => {
          edit(false)
          ballot(body, v)
        }}
      />
    )
  return (
    <>
      <ChatCanvas>
        <FlatList
          {...props}
          style={{ flex: 1, opacity: opened ? 1 : 0 }}
          data={items}
          keyExtractor={(entry) => entry.hash}
          refreshControl={pull}
          renderItem={({ item, index }) => {
            const own = item.to !== account
            if (locked.has(item.hash))
              return (
                <Touch disabled={busy} label={t('mlsOpen')} onPress={() => openMLS(item.hash)} style={row}>
                  <Icon name="shield" color={c.accent} />
                  <T color={c.accent}>{t('mlsOpen')}</T>
                </Touch>
              )
            const poll = polls.get(item.hash)
            if (poll)
              return (
                <PollCard
                  poll={poll}
                  t={t}
                  account={account}
                  vote={
                    canSend && routes.length && writable
                      ? (i) => ballot('✓', ['vote', poll.id, i])
                      : undefined
                  }
                />
              )
            return (
              <Bubble
                {...menu(item)}
                item={item}
                account={account}
                t={t}
                sending={busy}
                caption={own ? t('gYou') : 'from' in item ? person(item.from) : ''}
                animate={opened && arriving && index === items.length - 1}
              />
            )
          }}
          ListHeaderComponent={
            <View style={{ alignItems: 'center', paddingVertical: 20, gap: 8 }}>
              {older && (
                <Touch label={t('older')} onPress={more}>
                  <T color={c.accent}>{t('older')}</T>
                </Touch>
              )}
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
            <View style={{ ...row, gap: 4, alignItems: 'flex-end' }}>
              {routes.length > 0 && !text && (
                <Touch
                  label={t('pollNew')}
                  disabled={!canSend}
                  onPress={() => edit(true)}
                  style={{ backgroundColor: c.surface, borderRadius: 24 }}
                >
                  <Icon name="poll" color={c.accent} />
                </Touch>
              )}
              <View style={{ flex: 1 }}>
                <Composer
                  text={text}
                  compose={compose}
                  limit={360}
                  placeholder={(mls ? '🔒 MLS' : t('body')) + ' · #' + channel.name}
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
              </View>
            </View>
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
