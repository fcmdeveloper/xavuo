import React, { useContext, useState } from 'react'
import { Alert, View, Keyboard, NativeModules } from 'react-native'
import { Colors, Icon, Touch, Rise } from './motion'
import { T, Button, Input, row, spread } from './ui'
import {
  addChannel,
  addSpace,
  authorize,
  canPost,
  directory,
  grant,
  publication,
  respond,
  roles,
  sameSpace,
  type GroupEvent,
  type Link,
  type Role,
  type Space,
} from './groups'
import type { Profile } from './core'
import type { Key } from './i18n'
import type { Tr } from './workspace'
import { send, sync, type Active, type Save } from './transport'
import { conversations, short } from './social'
import { entropy } from './device'
import { randomId } from './vault'

export type Target = 'new' | Pick<Space, 'id' | 'owner'>
type Base = { p: Profile; t: Tr; busy: boolean }
type Job = (task: (active: Active, save: Save, profile: Profile) => Promise<void>, err: Key) => void
const labels = {
  admin: 'gAdmin',
  reader: 'gReader',
  member: 'gMember',
  owner: 'gOwner',
  group: 'gPrivate',
  community: 'gCommunity',
  talk: 'gTalk',
  news: 'gNews',
} as const
const panel = { padding: 17, borderRadius: 20, gap: 12 }
function Options<T extends keyof typeof labels>({
  items,
  chosen,
  set,
  t,
}: {
  items: readonly T[]
  chosen: T
  set: (x: T) => void
  t: Tr
}) {
  const c = useContext(Colors)
  return (
    <View style={{ ...row, flexWrap: 'wrap', gap: 8 }}>
      {items.map((k) => (
        <Touch
          key={k}
          label={t(labels[k])}
          selected={chosen === k}
          onPress={() => set(k)}
          style={{
            paddingHorizontal: 14,
            borderRadius: 24,
            backgroundColor: chosen === k ? c.accent : c.surface,
          }}
        >
          <T w={1} size={14} color={chosen === k ? c.onAccent : c.text}>
            {t(labels[k])}
          </T>
        </Touch>
      ))}
    </View>
  )
}
function RotationLab({ t, disabled }: { t: Tr; disabled: boolean }) {
  const c = useContext(Colors)
  const [state, change] = useState<'idle' | 'running' | 'passed' | 'failed'>('idle')
  async function check() {
    if (state === 'running' || disabled) return
    change('running')
    try {
      change((await NativeModules.XavuoDevice.mlsCheck()) === true ? 'passed' : 'failed')
    } catch {
      change('failed')
    }
  }
  return (
    <View style={{ ...panel, backgroundColor: c.surface }}>
      <View style={row}>
        <Icon name="shield" color={c.accent} />
        <T w={2} style={{ flex: 1 }}>
          {t('mlsLab')}
        </T>
      </View>
      <T color={c.muted} size={14}>
        {t('mlsHelp')}
      </T>
      <Button
        label={state === 'running' ? t('wait') : t('mlsCheck')}
        alt
        icon="recover"
        disabled={disabled || state === 'running'}
        onPress={check}
      />
      {(state === 'passed' || state === 'failed') && (
        <Rise key={state}>
          <View accessibilityLiveRegion="polite" style={{ gap: 6 }}>
            <T w={2} color={c.accent}>
              {t(state === 'passed' ? 'mlsOK' : 'mlsError')}
            </T>
            {state === 'passed' && <T size={14}>{t('mlsResult')}</T>}
          </View>
        </Rise>
      )}
    </View>
  )
}

export function SpaceShelf({
  p,
  t,
  busy,
  enter,
  edit,
  refresh,
}: { enter: (x: Target) => void; edit: (i: number) => void; refresh: (rebuild?: boolean) => void } & Base) {
  const c = useContext(Colors)
  const { spaces, memberships } = directory(p)
  const names = conversations(p)
  return (
    <>
      <View style={spread}>
        <T w={2} size={30}>
          {t('groups')}
        </T>
        <Touch
          label={t('gNew')}
          disabled={busy}
          onPress={() => enter('new')}
          style={{ borderRadius: 25, backgroundColor: c.accent }}
        >
          <Icon name="plus" color={c.onAccent} />
        </Touch>
      </View>
      {!spaces.length && (
        <Rise style={{ ...panel, backgroundColor: c.surface, padding: 22, gap: 18 }}>
          <Icon name="groups" color={c.accent} size={38} />
          <T w={2} size={22}>
            {t('gPrivate')} · {t('gCommunity')}
          </T>
          <T color={c.muted}>{t('gSubtitle')}</T>
          <Button label={t('gNew')} icon="plus" disabled={busy} onPress={() => enter('new')} />
        </Rise>
      )}
      {spaces.map((s, i) => {
        const mine = s.owner === p.account
        const links = memberships.filter((l) => sameSpace(l.space, s) && l.status !== 'closed')
        const invitation = !mine && links[0]?.status === 'invited'
        const creator = names.find((x) => x.address === s.owner)
        return (
          <Rise key={s.owner + s.id} delay={Math.min(i, 5) * 40}>
            <Touch
              label={s.name}
              disabled={busy}
              onPress={() => enter({ id: s.id, owner: s.owner })}
              style={{ ...row, ...panel, backgroundColor: c.surface }}
            >
              <View style={{ padding: 12, borderRadius: 16, backgroundColor: c.background }}>
                <Icon name={s.kind === 'group' ? 'groups' : 'network'} size={26} color={c.accent} />
              </View>
              <View style={{ flex: 1, gap: 5 }}>
                <T color={c.accent} w={1} size={13}>
                  {invitation ? t('gInvited') : t(labels[s.kind])} ·{' '}
                  {mine ? t('gOwner') : creator?.name || short(s.owner)}
                </T>
                <T size={19} w={2} limit={2}>
                  {s.name}
                </T>
                <T color={c.muted} size={13}>
                  {t('gChannels')} · {s.channels.length}
                  {mine
                    ? '    ' + t('gActive') + ' · ' + links.filter((l) => l.status === 'active').length
                    : ''}
                </T>
              </View>
              <Icon name="go" color={c.accent} />
            </Touch>
          </Rise>
        )
      })}
      {p.pending?.event?.kind === 'space' && (
        <T color={c.accent}>
          {t('pending')} · {short(p.pending.to)}
        </T>
      )}
      {p.trouble?.event?.kind === 'space' && <T>{t(p.trouble.state)}</T>}
      <Button alt label={t('gSync')} icon="recover" disabled={busy} onPress={() => refresh()} />
      <Button alt label={t('gHistory')} icon="time" disabled={busy} onPress={() => refresh(true)} />
      {p.coverage?.gap && <T color={c.muted}>{t('gap')}</T>}
      <RotationLab t={t} disabled={busy} />
      {!!p.groups.length && (
        <>
          <T w={2}>{t('gDrafts')}</T>
          {p.groups.map((x, i) => (
            <Touch key={i} label={x.title} onPress={() => edit(i)} disabled={busy} style={spread}>
              <T style={{ flex: 1 }}>{x.title}</T>
              <Icon name="go" />
            </Touch>
          ))}
        </>
      )}
    </>
  )
}

export function Community({
  p,
  t,
  busy,
  target,
  run,
  enter,
  exit,
}: { target: Target; run: Job; enter: (s: Target) => void; exit: () => void } & Base) {
  const c = useContext(Colors)
  const [kind, choose] = useState<Space['kind']>('group')
  const [name, title] = useState(''),
    [description, describe] = useState('')
  const [channel, select] = useState(''),
    [topic, rename] = useState(''),
    [mode, change] = useState<'news' | 'talk'>('talk')
  const [area, show] = useState<'channels' | 'people'>('channels')
  const [address, pick] = useState(''),
    [role, assign] = useState<Role>('member')
  const [body, compose] = useState(''),
    [notice, report] = useState<Key>()
  const { spaces, memberships, posts } = directory(p)
  const people = conversations(p).filter((x) => !p.blocked?.includes(x.address))
  const person = (a: string) => people.find((x) => x.address === a)?.name ?? short(a)
  const help = (key: Key) => (
    <T color={c.muted} size={14}>
      {t(key)}
    </T>
  )
  function field(key: Key, value: string, set: (s: string) => void, maxLength: number, multiline = false) {
    return (
      <Input
        accessibilityLabel={t(key)}
        placeholder={t(key)}
        value={value}
        onChangeText={set}
        editable={!busy}
        maxLength={maxLength}
        multiline={multiline}
      />
    )
  }
  if (target === 'new')
    return (
      <>
        <T w={2} size={29}>
          {t('gNew')}
        </T>
        <Options items={['group', 'community'] as const} chosen={kind} set={choose} t={t} />
        {field('gName', name, title, 48)}
        {field('gAbout', description, describe, 96, true)}
        <View style={{ ...panel, backgroundColor: c.surface }}>
          <T w={2} color={c.accent}>
            {t('gChannels')}
          </T>
          <T>
            # {t('gGeneral')} · {t('gTalk')}
          </T>
          {kind === 'community' && <T># {t('gNews')}</T>}
        </View>
        {help('gLocal')}
        <Button
          label={t('save')}
          icon="check"
          disabled={!name.trim() || busy}
          onPress={() => {
            Keyboard.dismiss()
            run(async (active, save, current) => {
              const created: Space = {
                kind,
                id: await randomId(entropy),
                owner: current.account,
                name: name.trim(),
                description: description.trim(),
                channels: [{ name: t('gGeneral'), mode: 'talk' }],
              }
              if (kind === 'community') created.channels.push({ name: t('gNews'), mode: 'news' })
              if (!active()) return
              await save(addSpace(current, created))
              if (active()) enter({ owner: created.owner, id: created.id })
            }, 'gError')
          }}
        />
      </>
    )
  const s = spaces.find((x) => sameSpace(x, target))
  if (!s)
    return (
      <>
        <T color={c.muted}>{t('gNotActive')}</T>
        <Button label={t('back')} onPress={exit} />
      </>
    )
  const owner = s.owner === p.account
  const links = memberships.filter((x) => sameSpace(x.space, s))
  const self = owner ? undefined : links.find((x) => x.member === p.account)
  const canSend = !busy && !p.pending && !p.vaultJob
  const selected = links.find((x) => x.member === address)
  const activeLinks = links.filter((x) => x.status === 'active' && !p.blocked?.includes(x.member))
  const currentChannel = s.channels.find((x) => x.name === channel) ?? s.channels[0]
  const targets = activeLinks.filter((x) => x.space.channels.some((ch) => ch.name === currentChannel.name))
  const recipient = owner ? targets.find((x) => x.member === address) : self
  const memberRole = owner ? 'owner' : (self?.role ?? 'reader')
  const dest = owner ? address : s.owner
  function transmit(action: Key, to: string, event: GroupEvent) {
    Keyboard.dismiss()
    try {
      authorize(p, to, event)
    } catch {
      return report('gError')
    }
    const detail = [
      s!.name,
      person(to),
      to,
      'role' in event ? t(labels[event.role]) : '',
      'body' in event ? '# ' + event.channel + '\n' + event.body : '',
      t('warn'),
    ]
      .filter(Boolean)
      .join('\n\n')
    Alert.alert(t(action), detail, [
      { text: t('cancel'), style: 'cancel' },
      {
        text: t(action),
        onPress: () => {
          report(undefined)
          run(async (active, save, profile) => {
            // Re-read the ledger immediately before committing a grant or channel post.
            const check = await sync(profile, active)
            if (!active()) return
            await save(check.profile)
            if (!active() || check.more) throw Error()
            const peer = check.profile.peers?.find((x) => x.card.account === to)
            if (!peer) throw Error()
            await send(check.profile, peer, event, entropy, active, save)
            if (!active()) return
            if (event.action === 'post') compose('')
            if (event.action === 'decline' || event.action === 'leave') exit()
          }, 'gError')
        },
      },
    ])
  }
  function action(key: Key, to: string, event: GroupEvent, alt = false, off = false) {
    return (
      <Button label={t(key)} disabled={!canSend || off} alt={alt} onPress={() => transmit(key, to, event)} />
    )
  }
  const refresh = (retry = false) =>
    run(async (active, save, current) => {
      if (retry && (!current.pending || current.pending.hash !== p.pending?.hash)) return
      const result = await sync(current, active, retry)
      if (!active()) return
      await save(result.profile)
      if (active()) report(result.more ? 'partial' : result.outcome)
    }, 'readFailure')
  const choosePerson = (who: string, l?: Link) => {
    pick(who)
    assign(l?.status === 'active' ? l.role : 'member')
    compose('')
    report(undefined)
  }
  const tabs = (['channels', 'people'] as const).map((tab) => (
    <Touch
      key={tab}
      selected={tab === area}
      label={t(tab === 'people' ? 'gRoles' : 'gChannels')}
      disabled={busy}
      onPress={() => {
        show(tab)
        choosePerson('')
      }}
      style={{ flex: 1, borderBottomWidth: 2, borderColor: tab === area ? c.accent : c.surface }}
    >
      <T w={2} color={tab === area ? c.accent : c.muted} size={15}>
        {t(tab === 'people' ? 'gRoles' : 'gChannels')}
      </T>
    </Touch>
  ))
  const post = recipient && publication(recipient, currentChannel.name, body.trim())
  let fits = true
  if (post && body.trim()) {
    try {
      authorize(p, dest, post)
    } catch {
      fits = false
    }
  }
  const feed = posts.filter(
    (x) =>
      sameSpace(x, s) && x.channel === currentChannel.name && (!owner || !address || x.member === address)
  )
  return (
    <>
      <Rise style={{ ...panel, backgroundColor: c.surface }}>
        <View style={row}>
          <Icon name={s.kind === 'group' ? 'groups' : 'network'} color={c.accent} size={26} />
          <T color={c.accent} w={1} size={14}>
            {t(labels[s.kind])} · {t(labels[memberRole])}
          </T>
        </View>
        <T w={2} size={25}>
          {s.name}
        </T>
        {!!s.description && <T>{s.description}</T>}
        {!owner && (
          <T color={c.muted} size={14}>
            {t('gOwner')} · {person(s.owner)} · {short(s.owner)}
          </T>
        )}
      </Rise>
      {notice && <T color={c.accent}>{t(notice)}</T>}
      {p.vaultJob && help('vaultPending')}
      {p.pending && (
        <>
          <T color={c.accent}>
            {t('pending')} · {short(p.pending.to)}
          </T>
          {p.pending.event?.kind === 'space' && (
            <Button
              alt
              label={t('retrySame')}
              disabled={busy}
              onPress={() =>
                Alert.alert(t('retrySame'), p.pending!.to + '\n\n' + t('warn'), [
                  { text: t('cancel'), style: 'cancel' },
                  { text: t('retrySame'), onPress: () => refresh(true) },
                ])
              }
            />
          )}
        </>
      )}
      {p.trouble?.event?.kind === 'space' && help(p.trouble.state)}
      {self?.status === 'invited' ? (
        <>
          <T w={2}>{t('gInvited')}</T>
          <T color={c.accent}>{t(labels[self.role])}</T>
          <T>{s.channels.map((x) => '# ' + x.name).join('   ')}</T>
          {help('gRoleHelp')}
          {help('gLimits')}
          {action('gJoin', s.owner, respond(self, 'accept'))}
          {action('decline', s.owner, respond(self, 'decline'), true)}
        </>
      ) : (
        <>
          <View style={row}>{tabs}</View>
          {area === 'people' ? (
            <Rise key="members" style={{ gap: 15 }}>
              {help('gRoleHelp')}
              {owner ? (
                <>
                  {!people.length && help('gNoContacts')}
                  {people.map((peer) => {
                    const a = peer.address,
                      l = links.find((x) => x.member === a)
                    const active = l?.status === 'active'
                    const needs = active && l.space.channels.length < s.channels.length
                    return (
                      <Touch
                        key={a}
                        label={peer.name}
                        selected={address === a}
                        disabled={busy}
                        onPress={() => choosePerson(a, l)}
                        style={{
                          ...row,
                          ...panel,
                          backgroundColor: c.surface,
                          borderWidth: 1,
                          borderColor: address === a ? c.accent : c.surface,
                        }}
                      >
                        <Icon name={active ? 'groups' : 'contacts'} color={c.accent} />
                        <View style={{ flex: 1, gap: 4 }}>
                          <T w={2}>{peer.name}</T>
                          <T color={c.muted} size={13}>
                            {short(a)}
                          </T>
                          <T size={13} color={c.accent}>
                            {active
                              ? t(labels[l.role])
                              : l?.status === 'invited'
                                ? t('gInvited')
                                : t('gInvite')}
                            {needs ? ' · ' + t('gUnsent') : ''}
                          </T>
                        </View>
                        <Icon name={address === a ? 'check' : 'go'} />
                      </Touch>
                    )
                  })}
                  {address && people.some((x) => x.address === address) && (
                    <>
                      <T w={2}>{person(address)}</T>
                      {selected?.status !== 'invited' && (
                        <>
                          <Options items={roles} chosen={role} set={assign} t={t} />
                          {action(
                            selected?.status === 'active' ? 'gApply' : 'gInvite',
                            address,
                            grant(s, role, selected),
                            false,
                            selected?.status === 'active' &&
                              selected.role === role &&
                              selected.space.channels.length === s.channels.length
                          )}
                        </>
                      )}
                      {selected &&
                        selected.status !== 'closed' &&
                        action(
                          selected.status === 'invited' ? 'gCancel' : 'gRevoke',
                          address,
                          respond(selected, 'remove'),
                          true
                        )}
                    </>
                  )}
                </>
              ) : (
                self && action('gExit', s.owner, respond(self, 'leave'), true)
              )}
            </Rise>
          ) : (
            <Rise key="channels" style={{ gap: 15 }}>
              <T w={2} size={18}>
                {t('gChannels')}
              </T>
              <View style={{ ...row, flexWrap: 'wrap', gap: 8 }}>
                {s.channels.map((x) => (
                  <Touch
                    key={x.name}
                    label={x.name}
                    disabled={busy}
                    selected={x === currentChannel}
                    onPress={() => {
                      select(x.name)
                      choosePerson('')
                    }}
                    style={{
                      paddingHorizontal: 14,
                      borderRadius: 18,
                      backgroundColor: x === currentChannel ? c.accent : c.surface,
                    }}
                  >
                    <T w={2} color={x === currentChannel ? c.onAccent : c.text}>
                      # {x.name}
                    </T>
                  </Touch>
                ))}
              </View>
              <T color={c.accent} w={1}>
                {t(labels[currentChannel.mode])}
              </T>
              {help('gLimits')}
              {owner &&
                (!targets.length ? (
                  <Button
                    alt
                    label={t(activeLinks.length ? 'gShared' : 'gNoMembers')}
                    onPress={() => show('people')}
                  />
                ) : (
                  <>
                    <T w={2}>{t('gTo')}</T>
                    <View style={{ ...row, flexWrap: 'wrap' }}>
                      {targets.map((l) => (
                        <Touch
                          key={l.member}
                          label={person(l.member)}
                          selected={address === l.member}
                          disabled={busy}
                          onPress={() => choosePerson(l.member, l)}
                          style={{
                            ...row,
                            borderRadius: 24,
                            backgroundColor: c.surface,
                            paddingHorizontal: 12,
                          }}
                        >
                          <Icon
                            name={address === l.member ? 'check' : 'contacts'}
                            color={c.accent}
                            size={16}
                          />
                          <T>{person(l.member)}</T>
                        </Touch>
                      ))}
                    </View>
                  </>
                ))}
              {!owner && !canPost(memberRole, currentChannel.mode) && (
                <View style={row}>
                  <Icon name="lock" color={c.muted} size={16} />
                  <T style={{ flex: 1 }} size={14} color={c.muted}>
                    {t(memberRole === 'reader' ? 'gReaderOnly' : 'gAnnouncementsOnly')}
                  </T>
                </View>
              )}
              {post && canPost(memberRole, currentChannel.mode) && (
                <>
                  {field('gMessage', body, compose, 360, true)}
                  {!fits && help('gTooBig')}
                  {action('gSend', dest, post, false, !fits || !body.trim())}
                </>
              )}
              {!feed.length && help('gNoPosts')}
              {feed
                .slice()
                .reverse()
                .map((x) => (
                  <View key={x.hash} style={{ ...panel, backgroundColor: c.surface }}>
                    <T size={13} color={c.accent}>
                      {x.author === p.account ? '→ ' + person(owner ? x.member : s.owner) : person(x.author)}
                    </T>
                    <T select>{x.body}</T>
                  </View>
                ))}
              {owner && s.channels.length < 6 && (
                <View style={{ ...panel, backgroundColor: c.surface }}>
                  <T size={18} w={2}>
                    {t('gNewChannel')}
                  </T>
                  {field('gChannel', topic, rename, 28)}
                  <T w={1} color={c.muted}>
                    {t('gChannelType')}
                  </T>
                  <Options items={['talk', 'news'] as const} chosen={mode} set={change} t={t} />
                  {help('gShared')}
                  <Button
                    label={t('gNewChannel')}
                    alt
                    icon="plus"
                    disabled={busy || !topic.trim()}
                    onPress={() => {
                      Keyboard.dismiss()
                      run(async (active, save, current) => {
                        await save(addChannel(current, s, { name: topic.trim(), mode }))
                        if (active()) {
                          select(topic.trim())
                          choosePerson('')
                          rename('')
                          report('gCreatedChannel')
                        }
                      }, 'gError')
                    }}
                  />
                </View>
              )}
            </Rise>
          )}
        </>
      )}
      <Button alt label={t('gSync')} disabled={busy} icon="recover" onPress={() => refresh()} />
    </>
  )
}
