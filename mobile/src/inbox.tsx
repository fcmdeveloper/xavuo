import { useContacts } from './PublicPanel'
import { DialogContext } from './dialog'
import React, { useContext, useMemo, useState } from 'react'
import { View } from 'react-native'
import type { Profile, Invitation, Letter } from './core'
import type { Tr } from './workspace'
import type { InboxState } from './watch'
import { Avatar } from './avatar'
import { Colors, Touch, Rise, Icon } from './motion'
import { unreadCounts } from './unread'
import { UnreadBadge, Button, T, Input, row, spread } from './ui'
import { Pulse } from './bubble'
import { setHidden, conversations, dismiss, short, receivesRequests, toggleBlock } from './social'

export type Destination = { editAlias?: boolean; pin?: string; expected?: string; reviewProfile?: boolean }
export type Actions = {
  chat: (target: Destination) => void
  busy: boolean
  inbox: InboxState
  update: (change: (p: Profile) => Profile) => void
}
function preview(last: Letter | undefined, t: Tr) {
  if (!last) return t('startChat')
  if (last.event?.kind === 'payment')
    return t('billReceipt') + ' · ' + last.event.value + ' ' + last.event.unit
  if (last.event?.kind === 'invoice') return t('billTitle') + ' · ' + last.event.value + ' ' + last.event.unit
  if (last.event) return t(last.event.kind === 'request' ? 'requestEvent' : 'profileEvent')
  return last.text.replace(/\s+/g, ' ')
}
function stamp(date?: number) {
  if (!date) return ''
  const d = new Date((date + 946684800) * 1000)
  const today = d.toDateString() === new Date().toDateString()
  return (today ? [d.getHours(), d.getMinutes()] : [d.getDate(), d.getMonth() + 1])
    .map((n) => String(n).padStart(2, '0'))
    .join(today ? ':' : '/')
}
export function Inbox({
  p,
  t,
  contacts,
  chat,
  inbox,
  busy,
  update,
}: Actions & { p: Profile; t: Tr; contacts: boolean }) {
  const showDialog = useContext(DialogContext)
  const c = useContext(Colors)
  const [query, search] = useState(''),
    [requests, toggle] = useState(false)
  const counts = useMemo(() => unreadCounts(p), [p])
  const [expanded, expand] = useState(false)
  const threads = useContacts(p).filter(
    (x) =>
      !x.hidden &&
      [x.name, x.address, x.sharedName ?? '', x.persona?.name ?? ''].some((s) =>
        s.toLowerCase().includes(query.trim().toLowerCase())
      )
  )
  const hidden = useMemo(
    () => (contacts && p.hiddenPeers?.length ? conversations(p).filter((x) => x.hidden) : []),
    [p, contacts]
  )
  function hide(address: string, name: string) {
    showDialog(
      t('hideContact'),
      name + '\n' + address + '\n\n' + t('hideHelp'),
      [
        { text: t('cancel'), style: 'cancel' },
        { text: t('hideContact'), onPress: () => update((current) => setHidden(current, address, true)) },
      ],
      'info'
    )
  }
  const count = p.requests?.length ?? 0
  const receiving = receivesRequests(p)
  const watching = !!p.keys && (!!p.listening || !!p.peers?.length)
  const panel = { gap: 12, padding: 16, borderRadius: 20, backgroundColor: c.surface }
  function reject(req: Invitation, block = false) {
    const action = t(block ? 'block' : 'decline')
    showDialog(action, t('localChange') + '\n\n' + req.from, [
      { text: t('cancel'), style: 'cancel' },
      {
        text: action,
        style: 'destructive',
        onPress: () => update((current) => dismiss(current, req, block)),
      },
    ])
  }
  return (
    <>
      <View style={spread}>
        <View style={{ flex: 1, gap: 4 }}>
          <T w={2} size={32}>
            {t(contacts ? 'contacts' : 'messages')}
          </T>
          <View style={{ ...row, gap: 5 }}>
            {watching ? (
              <Pulse active={inbox === 'live' || inbox === 'catchingUp'} />
            ) : (
              <Icon name="lock" color={c.accent} size={14} />
            )}
            <T color={c.muted} size={13} style={{ flexShrink: 1 }}>
              {watching ? t(inbox) : t('direct')}
            </T>
          </View>
        </View>
        <Touch
          label={t('newChat')}
          disabled={busy}
          onPress={() => chat({})}
          style={{ borderRadius: 24, backgroundColor: c.accent }}
        >
          <Icon name="plus" color={c.onAccent} size={25} />
        </Touch>
      </View>
      <View style={{ ...row, gap: 4, padding: 4, backgroundColor: c.surface, borderRadius: 18 }}>
        {([false, true] as const).map((isRequest) => {
          const active = requests === isRequest
          const label = isRequest
            ? t('requests') + (count ? ' · ' + count : '')
            : t(contacts ? 'verifiedPeers' : 'chats')
          return (
            <View style={{ flex: 1 }} key={String(isRequest)}>
              <Touch
                label={label}
                selected={active}
                onPress={() => toggle(isRequest)}
                style={{
                  borderRadius: 15,
                  backgroundColor: active ? c.background : 'transparent',
                  paddingHorizontal: 4,
                }}
              >
                <T
                  w={2}
                  size={14}
                  color={active || (isRequest && count) ? c.accent : c.muted}
                  style={{ textAlign: 'center' }}
                >
                  {label}
                </T>
              </Touch>
            </View>
          )
        })}
      </View>
      {requests ? (
        <Rise style={{ gap: 14 }}>
          {!receiving && p.keys ? (
            <View style={panel}>
              <T size={14} color={c.muted}>
                {t('listenHelp')}
              </T>
              <Button
                label={t('listen')}
                disabled={busy}
                onPress={() => update((current) => ({ ...current, listening: true, coverage: undefined }))}
              />
            </View>
          ) : (
            !count && <T color={c.muted}>{t('closedInbox')}</T>
          )}
          {receiving && (
            <Touch
              label={t('pauseRequests')}
              disabled={busy}
              onPress={() => update((current) => ({ ...current, listening: false }))}
              style={{ ...row, justifyContent: 'flex-start' }}
            >
              <Icon name="lock" size={16} color={c.muted} />
              <T size={14} color={c.muted} style={{ flexShrink: 1 }}>
                {t('pauseRequests')}
              </T>
            </Touch>
          )}
          {!p.keys && <Button label={t('enable')} onPress={() => chat({})} />}
          {count === 32 && <T color={c.accent}>{t('limitInbox')}</T>}
          {p.requests?.map((req) => (
            <Rise style={panel} key={req.hash}>
              <View style={row}>
                <Icon name="lock" color={c.accent} />
                <T style={{ flex: 1 }} w={1} size={14} select>
                  {req.from}
                </T>
              </View>
              <T color={c.muted} size={14}>
                {t('quarantine')}
              </T>
              <Button
                label={t('verifyRequest')}
                icon="shield"
                disabled={busy}
                onPress={() => chat({ expected: req.from })}
              />
              <View style={{ ...row, justifyContent: 'space-around' }}>
                {(['decline', 'block'] as const).map((k) => (
                  <Touch key={k} label={t(k)} disabled={busy} onPress={() => reject(req, k === 'block')}>
                    <T w={1}>{t(k)}</T>
                  </Touch>
                ))}
              </View>
            </Rise>
          ))}
          {p.blocked?.map((address) => (
            <View key={address} style={spread}>
              <T size={14} color={c.muted}>
                {short(address)}
              </T>
              <Touch
                label={t('unblock')}
                disabled={busy}
                onPress={() => update((current) => toggleBlock(current, address))}
              >
                <T color={c.accent}>{t('unblock')}</T>
              </Touch>
            </View>
          ))}
        </Rise>
      ) : !p.peers?.length ? (
        <Rise style={panel}>
          <View style={row}>
            <Icon name="shield" color={c.accent} />
            <T w={2} style={{ flex: 1 }}>
              {t('newChat')}
            </T>
          </View>
          <T color={c.muted} size={14}>
            {t('linkHelp')}
          </T>
          <Button label={t(p.keys ? 'newChat' : 'enable')} icon="go" onPress={() => chat({})} />
        </Rise>
      ) : (
        <>
          <Input
            value={query}
            placeholder={t('lookup')}
            accessibilityLabel={t('lookup')}
            onChangeText={search}
            maxLength={80}
          />
          {!!hidden.length && (
            <View style={panel}>
              <Touch label={t('hiddenList')} style={spread} onPress={() => expand(!expanded)}>
                <T w={2} style={{ flex: 1 }}>
                  {t('hiddenList')} · {hidden.length}
                </T>
                <Icon name={expanded ? 'close' : 'go'} color={c.accent} />
              </Touch>
              {expanded &&
                hidden.map((x) => (
                  <View style={row} key={x.address}>
                    <View style={{ flex: 1, gap: 4 }}>
                      <T limit={1} w={2}>
                        {x.name}
                      </T>
                      <T color={c.muted} size={13}>
                        {short(x.address)}
                      </T>
                    </View>
                    <Touch
                      label={t('unhideContact') + ' · ' + x.name}
                      disabled={busy}
                      onPress={() => update((current) => setHidden(current, x.address, false))}
                    >
                      <T color={c.accent} size={14} w={2}>
                        {t('unhideContact')}
                      </T>
                    </Touch>
                  </View>
                ))}
            </View>
          )}
          {!threads.length && (query.length > 0 || !hidden.length) && <T color={c.muted}>{t('noMatches')}</T>}
          <View>
            {threads.map(
              (
                {
                  address,
                  publicToken,
                  peer,
                  name,
                  alias,
                  sharedName,
                  state,
                  persona,
                  last,
                  sharing,
                  concealed,
                },
                i
              ) => {
                const unread = contacts ? 0 : (counts.get(address) ?? 0)
                const queued = p.outbox?.filter((x) => x.scope === address)
                const note =
                  sharing === 'contactBlocked'
                    ? t('contactBlocked')
                    : contacts
                      ? (alias && sharedName && sharedName !== alias ? sharedName + ' · ' : '') +
                        short(address)
                      : queued?.length
                        ? t(queued[0].paused ? 'queuePaused' : 'inQueue') + ' · ' + queued.length
                        : state
                          ? t(state)
                          : concealed
                            ? t('messageHidden')
                            : preview(last, t)
                return (
                  <Rise key={peer.pin} delay={Math.min(i, 5) * 45}>
                    <View style={{ ...row, gap: 0, width: '100%' }}>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Touch
                          label={name + ' · ' + note + (unread ? ' · ' + unread + ' ' + t('unread') : '')}
                          disabled={busy}
                          onPress={() => chat({ pin: peer.pin })}
                          style={{
                            ...row,
                            width: '100%',
                            paddingVertical: 14,
                            borderBottomWidth: 1,
                            borderColor: c.surface,
                          }}
                        >
                          <Rise key={persona?.avatar ?? 'default'}>
                            <Avatar
                              account={address}
                              publicToken={publicToken}
                              nft={persona?.nft}
                              index={persona?.avatar ?? parseInt(peer.pin.slice(0, 2), 16) % 6}
                            />
                          </Rise>
                          <View style={{ flex: 1, gap: 5 }}>
                            <View style={{ ...spread, gap: 6 }}>
                              <T w={2} size={17} limit={1} style={{ flex: 1 }}>
                                {name}
                              </T>
                              {contacts ? (
                                <Icon name="shield" size={17} color={c.accent} />
                              ) : (
                                <T size={12} color={c.muted}>
                                  {stamp(last?.date)}
                                </T>
                              )}
                            </View>
                            <View style={{ ...row, gap: 4 }}>
                              {!contacts && !state && last?.from === p.account && (
                                <Icon name="check" size={15} color={c.accent} />
                              )}
                              <T
                                size={14}
                                limit={1}
                                style={{ flex: 1 }}
                                color={state && !contacts ? c.accent : c.muted}
                              >
                                {note}
                              </T>
                              {unread > 0 && <UnreadBadge count={unread} />}
                            </View>
                            {sharing === 'profileChanged' && (
                              <T color={c.accent} size={12}>
                                {t('profileChanged')}
                              </T>
                            )}
                          </View>
                        </Touch>
                      </View>
                      {contacts && (
                        <Touch
                          label={t('contacts') + ' · ' + name}
                          disabled={busy}
                          onPress={() =>
                            showDialog(
                              name,
                              address,
                              [
                                {
                                  text: t('chatAlias'),
                                  icon: 'contacts',
                                  onPress: () => chat({ pin: peer.pin, editAlias: true }),
                                },
                                ...(p.pending?.to === address
                                  ? []
                                  : [
                                      {
                                        text: t('hideContact'),
                                        icon: 'close' as const,
                                        onPress: () => hide(address, name),
                                      },
                                    ]),
                                { text: t('cancel'), style: 'cancel' },
                              ],
                              'info'
                            )
                          }
                        >
                          <Icon name="menu" color={c.muted} size={21} />
                        </Touch>
                      )}
                    </View>
                  </Rise>
                )
              }
            )}
          </View>
        </>
      )}
    </>
  )
}
