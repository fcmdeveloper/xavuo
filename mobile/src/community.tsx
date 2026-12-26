import { collection, requireCollection, CollectionError, parseNFT } from './nfts'
import { quickSendHint, useDeliveryCost } from './useDeliveryCost'
import { checkFunds } from './cost'
import { ChannelOrder } from './ChannelOrder'
import { MLSPanel } from './MLSPanel'
import { runMLS } from './device'
import { room, sessionMode, openPost, sealPost, remembered } from './epochs'
import { ballotOf, tally, summary } from './polls'
import { useMessageMenu } from './messageMenu'
import { groupCounts } from './unread'
import { distribute, validPlan } from './distribution'
import { useDelayed } from './useDelayed'
import { DialogContext, toneColor } from './dialog'
import React, { useContext, useState, useMemo, useRef } from 'react'
import { View, Keyboard, NativeModules, ScrollView, Switch } from 'react-native'
import { Colors, Icon, Touch, Rise } from './motion'
import { T, UnreadBadge, Button, Input, row, spread } from './ui'
import {
  localOrder,
  orderPlan,
  individualMode,
  detailsPlan,
  addChannel,
  addSpace,
  authorize,
  channelRoutes,
  channelEntries,
  setSpaceIcon,
  hasChanges,
  directory,
  grant,
  listed,
  postPlan,
  rosterPlan,
  type Ballot,
  type Delivery,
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
import { network, send, sync, type Active, type Save } from './transport'
import { Pulse } from './bubble'
import { NFTChoice } from './NFTChoice'
import { Avatar, IconChoice } from './avatar'
import { useOutbox, OutboxLane } from './OutboxLane'
import { channelScope, channelText, recheckPlan } from './outbox'
import { GroupThread } from './groupThread'
import type { InboxState } from './watch'
import { conversations, short } from './social'
import { entropy } from './device'
import { randomId } from './vault'

export type Target = 'new' | Pick<Space, 'id' | 'owner'>
type Base = { p: Profile; t: Tr; busy: boolean }
type Job = (task: (active: Active, save: Save, profile: Profile) => Promise<void>, err: Key) => Promise<void>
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

function SpaceIcon({ space, size = 46 }: { space: Space; size?: number }) {
  const c = useContext(Colors)
  if (space.avatar !== undefined)
    return <Avatar nft={space.nft} account={space.owner} index={space.avatar} size={size} />
  return (
    <View
      style={{
        alignItems: 'center',
        justifyContent: 'center',
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: c.accent + '15',
      }}
    >
      <Icon name={space.kind === 'group' ? 'groups' : 'network'} size={size * 0.52} color={c.accent} />
    </View>
  )
}
export function SpaceShelf({
  p,
  t,
  busy,
  enter,
  edit,
  rebuild,
}: { enter: (x: Target) => void; edit: (i: number) => void; rebuild: () => void } & Base) {
  const c = useContext(Colors)
  const [tools, openTools] = useState(false)
  const { spaces, memberships, posts } = directory(p)
  const names = conversations(p)
  return (
    <>
      <View style={spread}>
        <T w={2} size={30}>
          {t('groups')}
        </T>
        <View style={{ ...row, gap: 4 }}>
          <Touch
            label={t('gNew')}
            disabled={busy}
            onPress={() => enter('new')}
            style={{ borderRadius: 25, backgroundColor: c.accent }}
          >
            <Icon name="plus" color={c.onAccent} />
          </Touch>
          <Touch label={t('gTools')} disabled={busy} selected={tools} onPress={() => openTools(!tools)}>
            <Icon name={tools ? 'close' : 'menu'} />
          </Touch>
        </View>
      </View>
      {tools && (
        <Rise style={{ gap: 12 }}>
          <Button alt label={t('gHistory')} icon="time" disabled={busy} onPress={rebuild} />
          {__DEV__ && <RotationLab t={t} disabled={busy} />}
        </Rise>
      )}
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
        const count = [...groupCounts(p, s).values()].reduce((a, b) => a + b, 0)
        const mine = s.owner === p.account
        const links = memberships.filter((l) => sameSpace(l.space, s) && l.status !== 'closed')
        const invitation = !mine && links[0]?.status === 'invited'
        const waiting = s.channels.find((ch) => p.outbox?.some((x) => x.scope === channelScope(s, ch.name)))
        const last = posts
          .slice()
          .reverse()
          .find((post) => sameSpace(post, s))
        const letter = last && p.letters?.find((x) => x.hash === last.hash)
        const e = letter?.event
        const preview =
          letter && e?.kind === 'space' && e.action === 'post' && e.mls
            ? remembered(p, s, e, letter.from)
            : undefined
        const creator = names.find((x) => x.address === s.owner)
        return (
          <Rise key={s.owner + s.id} delay={Math.min(i, 5) * 40}>
            <Touch
              label={s.name}
              disabled={busy}
              onPress={() => enter({ id: s.id, owner: s.owner })}
              style={{ ...row, ...panel, backgroundColor: c.surface }}
            >
              <SpaceIcon space={s} size={52} />
              <View style={{ flex: 1, gap: 5 }}>
                <T color={c.accent} w={1} size={13}>
                  {invitation ? t('gInvited') : t(labels[s.kind])} ·{' '}
                  {mine ? t('gOwner') : creator?.name || short(s.owner)}
                </T>
                <T size={19} w={2} limit={2}>
                  {s.name}
                </T>
                <T color={c.muted} size={13} limit={1}>
                  {waiting
                    ? '# ' + waiting.name + ' · ' + t('inQueue')
                    : last && !invitation
                      ? '#' + last.channel + '  ·  ' + (preview ?? last.body)
                      : t('gChannels') + ' · ' + s.channels.length}
                </T>
              </View>
              {count > 0 && <UnreadBadge count={count} />}
              <Icon name="go" color={c.accent} />
            </Touch>
          </Rise>
        )
      })}
      {p.groupQueue?.length && !p.pending ? (
        <T color={c.accent}>
          {t('gLeft')} · {spaces.find((x) => sameSpace(x, p.groupQueue![0].event))?.name} ·{' '}
          {p.groupQueue.length}
        </T>
      ) : null}
      {p.pending?.event?.kind === 'space' && (
        <T color={c.accent}>
          {t('pending')} · {short(p.pending.to)}
        </T>
      )}
      {p.trouble?.event?.kind === 'space' && <T>{t(p.trouble.state)}</T>}
      {p.coverage?.gap && <T color={c.muted}>{t('gap')}</T>}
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
  visible,
  pull,
  configuring,
  configure,
  error,
  inbox,
  run,
  enter,
  exit,
}: {
  visible: (topic?: string) => void
  target: Target
  pull?: React.ReactElement
  configuring: boolean
  configure: (open: boolean) => void
  error?: Key
  inbox: InboxState
  run: Job
  enter: (s: Target) => void
  exit: () => void
} & Base) {
  const price = useDeliveryCost(t)
  const showDialog = useContext(DialogContext)
  const c = useContext(Colors)
  const menu = useMessageMenu(p, t, busy, run)
  const delayed = useDelayed(p.pending?.hash)
  const [gated, restrict] = useState(false),
    [issuer, setIssuer] = useState(''),
    [taxon, setTaxon] = useState('')
  const [icon, setIcon] = useState<number>()
  const rail = useRef<React.ElementRef<typeof ScrollView>>(null)
  const [kind, choose] = useState<Space['kind']>('group')
  const [name, title] = useState(''),
    [description, describe] = useState('')
  const [channel, select] = useState(''),
    [topic, rename] = useState(''),
    [mode, change] = useState<'news' | 'talk'>('talk')
  const [dragging, setDragging] = useState(false)
  const [area, show] = useState<'channels' | 'people'>('people')
  const [address, pick] = useState(''),
    [role, assign] = useState<Role>('member')
  const box = useOutbox(p)
  const pressed = useRef(false)
  const [drafts, write] = useState(new Map<string, string>()),
    [notice, report] = useState<Key>()
  const { spaces, memberships, posts } = useMemo(
    () => directory(p),
    [p.spaces, p.letters, p.blocked, p.account]
  )
  const { roster, outdated } = useMemo(() => {
    const space = target === 'new' ? undefined : spaces.find((x) => sameSpace(x, target))
    try {
      return { roster: space?.owner === p.account ? rosterPlan(p, space) : [], outdated: false }
    } catch {
      return { roster: [], outdated: true }
    }
  }, [spaces, target, p.peers, p.blocked, p.account])
  React.useEffect(() => {
    if (channel || target === 'new') return
    const channels = spaces.find((x) => sameSpace(x, target))?.channels
    const first =
      channels?.find((ch) => p.outbox?.some((m) => m.scope === channelScope(target, ch.name))) ??
      channels?.[0]
    if (first) select(first.name)
  }, [channel, target, spaces, p.outbox])
  const mounted = useRef(false)
  React.useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  const people = useMemo(() => conversations(p).filter((x) => !p.blocked?.includes(x.address)), [p])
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
  const sheet = { flexGrow: 1, paddingHorizontal: 20, paddingTop: 12, paddingBottom: 28, gap: 16 }
  const back = (
    <Touch
      disabled={busy}
      label={t('back')}
      onPress={() => {
        Keyboard.dismiss()
        if (configuring) configure(false)
        else exit()
      }}
    >
      <Icon name="back" />
    </Touch>
  )
  const feedback = error || notice
  const info = (
    <View accessibilityLiveRegion="polite">
      {busy
        ? help('wait')
        : feedback && (
            <T size={14} color={error ? toneColor(c, 'danger') : c.accent}>
              {t(feedback)}
            </T>
          )}
    </View>
  )
  if (target === 'new')
    return (
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={sheet}>
        <View style={row}>
          {back}
          <T w={2} size={24}>
            {t('gNew')}
          </T>
        </View>
        <IconChoice t={t} value={icon} pick={setIcon} busy={busy} />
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
        <View style={{ ...panel, backgroundColor: c.surface }}>
          <View style={spread}>
            <T w={2} style={{ flex: 1 }}>
              {t('gateTitle')}
            </T>
            <Switch
              accessibilityLabel={t('gateTitle')}
              value={gated}
              disabled={busy}
              onValueChange={restrict}
              trackColor={{ true: c.accent }}
            />
          </View>
          {gated && (
            <>
              <Input
                accessibilityLabel={t('lineIssuer')}
                placeholder={t('lineIssuer')}
                value={issuer}
                onChangeText={setIssuer}
                maxLength={35}
                editable={!busy}
              />
              <Input
                accessibilityLabel={t('gateTaxon')}
                placeholder={t('gateTaxon')}
                keyboardType="number-pad"
                value={taxon}
                onChangeText={setTaxon}
                maxLength={10}
                editable={!busy}
              />
              {help('gateHelp')}
            </>
          )}
        </View>
        {help('gLocal')}
        {help('freeLocal')}
        <Button
          label={t('save')}
          icon="check"
          disabled={!name.trim() || busy || (gated && (!issuer.trim() || !taxon))}
          onPress={() => {
            Keyboard.dismiss()
            run(async (active, save, current) => {
              let gate
              if (gated) {
                try {
                  gate = collection(issuer, taxon)
                  const selected = gate
                  await network(active, (call, n) => requireCollection(call, n, selected, [current.account]))
                } catch {
                  if (active()) showDialog(t('gateTitle'), t('gateError'))
                  return
                }
                if (!active()) return
              }
              const created: Space = {
                ...(gate ? { gate } : {}),
                kind,
                ...(icon === undefined ? {} : { avatar: icon }),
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
        {info}
      </ScrollView>
    )
  const s = spaces.find((x) => sameSpace(x, target))
  if (!s)
    return (
      <View style={sheet}>
        <T color={c.muted}>{t('gNotActive')}</T>
        <Button label={t('back')} onPress={exit} />
      </View>
    )
  const owner = s.owner === p.account
  const links = memberships.filter((x) => sameSpace(x.space, s))
  const self = owner ? undefined : links.find((x) => x.member === p.account)
  const counts = groupCounts(p, s)
  const canSend =
    !p.paymentJob &&
    !p.publicJob &&
    !busy &&
    !p.pending &&
    !p.vaultJob &&
    !p.trustJob &&
    !p.groupQueue?.length
  const queued = p.groupQueue
  const paused = queued?.length && !p.pending && sameSpace(queued[0].event, s) ? queued : undefined
  const selected = links.find((x) => x.member === address)
  const mls = room(p, s)
  const encryption = sessionMode(p, s)
  const useMLS = encryption === 'mls'
  const canPublish = canSend && (encryption === 'individual' || useMLS)
  const switchPlan = owner && mls.live ? individualMode(p, s, mls.live.group).plan : []
  const updates = owner ? detailsPlan(p, s) : []

  const activeLinks = links.filter((x) => x.status === 'active' && !p.blocked?.includes(x.member))
  const currentChannel = s.channels.find((x) => x.name === channel) ?? s.channels[0]
  const entries = channelEntries(p, s, currentChannel.name, posts)
  const polls = tally(entries)
  const routes = channelRoutes(p, s, currentChannel.name, links)
  const manageChannels = owner || self?.role === 'admin'
  const channelHelp = (
    <View style={row}>
      <T w={1} color={c.muted} style={{ flex: 1 }}>
        {t('gChannelType')}
      </T>
      <Touch
        label={t('gChannelType')}
        onPress={() => showDialog(t('gChannelType'), t('gChannelHelp'), [], 'info')}
      >
        <Icon name="info" color={c.accent} />
      </Touch>
    </View>
  )
  const memberRole = owner ? 'owner' : (self?.role ?? 'reader')
  const body = drafts.get(currentChannel.name) ?? ''
  const scope = channelScope(s, currentChannel.name)
  const preparing = box.rows.some((x) => x.scope === scope)
  const canQueue = box.available && !outdated && !roster.length && (encryption === 'individual' || useMLS)
  const compose = (value: string) =>
    write((prev) => {
      const next = new Map(prev)
      if (value) next.set(currentChannel.name, value)
      else next.delete(currentChannel.name)
      return next
    })
  async function deliverPlan(plan: Delivery[], active: Active, save: Save, current: Profile) {
    const e = plan[0].event
    let deliveries = plan
    if (plan.length > 1 || (useMLS && e.action === 'post' && !e.ballot)) {
      await network(active, (call, seq) => checkFunds(call, current.account, seq, plan.length))
      if (!active()) return
    }
    if (s?.gate && e.action === 'post') {
      const gate = s.gate
      try {
        await network(active, (call, n) =>
          requireCollection(call, n, gate, [current.account, ...plan.map((x) => x.to)])
        )
      } catch {
        if (active()) showDialog(t('gateTitle'), t('gateError'))
        return
      }
      if (!active()) return
    }
    if (e.action === 'post' && !e.ballot && !e.mls && useMLS && mls.live) {
      if (!s || !e.batch || room(current, s).live?.state !== mls.live.state)
        throw Error('MLS session changed')
      const sealed = await sealPost(current, s, e.channel, e.body, e.batch, runMLS)
      if (!active()) return
      if (
        plan.length !== sealed.plan.length ||
        plan.some((x, i) => x.to !== sealed.plan[i].to || x.event.prior !== sealed.plan[i].event.prior)
      )
        throw Error('Changed')
      current = sealed.profile
      deliveries = sealed.plan
      await save(current)
      if (!active()) return
    }
    try {
      await distribute(current, deliveries, entropy, active, save, () => {})
    } catch (err) {
      if (err instanceof CollectionError) {
        if (active()) showDialog(t('gateTitle'), t('gateError'))
        return
      }
      throw err
    }
  }
  function confirmPlan(key: Key, plan: Delivery[], quick = false, enqueue?: () => void) {
    const start = () => {
      report(undefined)
      if (enqueue) return enqueue()
      void run(
        (active, save, current) => deliverPlan(plan, active, save, current),
        useMLS && plan[0].event.action === 'post' && !plan[0].event.mls && !plan[0].event.ballot
          ? 'mlsProblem'
          : 'gPaused'
      )
    }
    if (quick) return start()
    const e = plan[0].event
    const detail = [
      s!.name,
      e.action === 'post'
        ? '# ' + e.channel + '\n' + (e.mls ? '🔒 MLS' : summary(e.ballot, e.body, polls))
        : e.action === 'order'
          ? e.names.map((n) => '# ' + n).join('  →  ')
          : e.action === 'individual'
            ? t('modeExplain')
            : e.action === 'details'
              ? [
                  t('shareChanges'),
                  e.space.channels.map((ch) => '# ' + ch.name).join(' · '),
                  e.space.nft?.startsWith('w') ? t('externalNFT') : undefined,
                  parseNFT(e.space.nft)?.id,
                ]
                  .filter(Boolean)
                  .join('\n')
              : t('gLimits'),
      ...new Set(
        plan.map(
          ({ to, event }) =>
            (event.action === 'remove' ? t('gRevoke') + ' · ' : '') + person(to) + ' · ' + short(to)
        )
      ),
      price(plan.length),
      t('gPublic'),
      ...(enqueue && !p.mainnet ? [quickSendHint(t)] : []),
    ].join('\n\n')
    showDialog(
      t(key),
      detail,
      [
        { text: t('cancel'), style: 'cancel' },
        {
          text: t(key),
          onPress: start,
          style: plan.some((d) => d.event.action === 'remove') ? 'destructive' : undefined,
        },
      ],
      'warning',
      () => {
        pressed.current = false
      }
    )
  }
  async function publish(value = body, ballot?: Ballot) {
    if (!s || !(ballot ? canPublish : canQueue) || !value.trim() || pressed.current) return
    pressed.current = true
    try {
      const batch = await randomId(entropy)
      if (!mounted.current) return
      if (ballot) {
        pressed.current = false
        return confirmPlan(
          ballot[0] === 'vote' ? 'pollVote' : 'pollNew',
          postPlan(p, s, currentChannel.name, value.trim(), batch, ballot)
        )
      }
      const { plan, message } = channelText(p, s, currentChannel.name, value.trim(), batch)
      confirmPlan('gSend', plan, !!p.quickSend, () => {
        box.push(message)
        write((old) => {
          if (old.get(currentChannel.name) !== value) return old
          const next = new Map(old)
          next.delete(currentChannel.name)
          return next
        })
        pressed.current = false
      })
    } catch {
      pressed.current = false
      report('gError')
    }
  }
  function transmit(action: Key, to: string, event: GroupEvent) {
    Keyboard.dismiss()
    try {
      authorize(p, to, event)
      if (event.action === 'remove' && selected?.status === 'active' && activeLinks.some((l) => l.roster)) {
        const updates = rosterPlan(p, s!, to)
        if (updates.length) return confirmPlan(action, [...updates, { to, event }])
      }
    } catch {
      return report('gError')
    }
    const detail = [
      s!.name,
      person(to),
      to,
      'role' in event ? t(labels[event.role]) : '',
      s!.gate && event.action !== 'remove' && event.action !== 'decline' && event.action !== 'leave'
        ? t('gateTitle') + ' · ' + s!.gate![0] + ' · ' + s!.gate![1]
        : '',
      event.action === 'invite' || event.action === 'accept' ? t('gLimits') : '',
      'body' in event ? '# ' + event.channel + '\n' + event.body : '',
      price(1),
      t('gPublic'),
    ]
      .filter(Boolean)
      .join('\n\n')
    showDialog(t(action), detail, [
      { text: t('cancel'), style: 'cancel' },
      {
        text: t(action),
        style: ['remove', 'leave', 'decline'].includes(event.action) ? 'destructive' : undefined,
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
            try {
              await send(check.profile, peer, event, entropy, active, save)
            } catch (err) {
              if (err instanceof CollectionError) {
                if (active()) showDialog(t('gateTitle'), t('gateError'))
                return
              }
              throw err
            }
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
  const retryPending = () =>
    run(async (active, save, current) => {
      if (!current.pending || current.pending.hash !== p.pending?.hash) return
      const result = await sync(current, active, true)
      if (!active()) return
      await save(result.profile)
      if (active()) report(result.more ? 'partial' : result.outcome)
    }, 'readFailure')
  const choosePerson = (who: string, l?: Link) => {
    pick(who)
    assign(l?.status === 'active' ? l.role : 'member')
    report(undefined)
  }
  const tabs = (['people', 'channels'] as const).map((tab) => (
    <View key={tab} style={{ flex: 1 }}>
      <Touch
        selected={tab === area}
        label={t(tab === 'people' ? 'gRoles' : 'gChannels')}
        disabled={busy}
        onPress={() => {
          show(tab)
          choosePerson('')
        }}
        style={{ borderBottomWidth: 2, borderColor: tab === area ? c.accent : c.surface }}
      >
        <T w={2} color={tab === area ? c.accent : c.muted} size={15}>
          {t(tab === 'people' ? 'gRoles' : 'gChannels')}
        </T>
      </Touch>
    </View>
  ))

  const invited = self?.status === 'invited'
  const status = (
    <>
      {((!busy && feedback) || (!preparing && busy && !p.pending)) && info}
      {!configuring && encryption !== 'individual' && !useMLS && (
        <Touch label={t('mlsKeys')} disabled={busy} onPress={openSettings} style={row}>
          <Icon name="shield" color={c.accent} />
          <T style={{ flex: 1 }} color={c.accent} size={14}>
            {t(encryption === 'changing' ? 'modePending' : 'mlsStale')}
          </T>
          <Icon name="go" color={c.accent} />
        </Touch>
      )}
      {p.trustJob && help('linePending')}
      {p.vaultJob && help('vaultPending')}
      {queued?.length && !sameSpace(queued[0].event, s) ? help('gElsewhere') : null}
      {self?.roster && self.roster.parts.length !== self.roster.pages && help('gUpdating')}
      {queued?.length && sameSpace(queued[0].event, s) ? (
        <View style={row}>
          <T size={13} color={c.muted} style={{ flex: 1 }}>
            {t('gLeft')} · {queued.length}
          </T>
          {paused && !busy && (
            <>
              {validPlan(p, paused) && (
                <Touch label={t('gResume')} onPress={() => confirmPlan('gResume', paused)}>
                  <T color={c.accent}>{t('gResume')}</T>
                </Touch>
              )}
              <Touch
                label={t('cancel')}
                onPress={() =>
                  showDialog(t('cancel'), t('gStop'), [
                    { text: t('back'), style: 'cancel' },
                    {
                      text: t('cancel'),
                      style: 'destructive',
                      onPress: () =>
                        run(async (_, save, current) => {
                          if (!current.pending && current.groupQueue === queued)
                            await save({ ...current, groupQueue: undefined })
                        }, 'gError'),
                    },
                  ])
                }
              >
                <Icon name="close" />
              </Touch>
            </>
          )}
        </View>
      ) : null}
      {!configuring && owner && (roster.length > 0 || outdated) && (
        <Touch label={t('gUpdate')} onPress={openSettings}>
          <T color={c.accent}>{t(outdated ? 'gChanges' : 'gUpdate')}</T>
        </Touch>
      )}
      {p.pending &&
        (configuring ||
          invited ||
          p.pending.event?.kind !== 'space' ||
          p.pending.event.action !== 'post' ||
          !sameSpace(p.pending.event, s) ||
          p.pending.event.channel !== currentChannel.name) && (
          <>
            <T color={c.accent}>
              {t('pending')} · {short(p.pending.to)}
            </T>
            {delayed &&
              (configuring || invited) &&
              p.pending.event?.kind === 'space' &&
              sameSpace(p.pending.event, s) && (
                <Button
                  alt
                  label={t('retrySame')}
                  disabled={busy}
                  onPress={() =>
                    showDialog(t('retrySame'), p.pending!.to + '\n\n' + t('warn'), [
                      { text: t('cancel'), style: 'cancel' },
                      { text: t('retrySame'), onPress: () => retryPending() },
                    ])
                  }
                />
              )}
          </>
        )}
      {p.trouble?.event?.kind === 'space' && sameSpace(p.trouble.event, s) && help(p.trouble.state)}
    </>
  )
  function openSettings() {
    Keyboard.dismiss()
    choosePerson('')
    show('people')
    configure(true)
  }
  const header = (
    <View style={{ ...row, gap: 6, paddingHorizontal: 8, paddingVertical: 6 }}>
      {back}
      <Rise key={s.avatar ?? 'original'}>
        <SpaceIcon space={s} size={42} />
      </Rise>
      <View style={{ flex: 1, gap: 2, paddingLeft: 4 }}>
        <T w={2} size={18} limit={1}>
          {s.name}
        </T>
        <View style={{ ...row, gap: 4 }}>
          <Pulse active={inbox === 'live' || inbox === 'catchingUp'} />
          <T size={12} color={c.muted} style={{ flexShrink: 1 }} limit={1}>
            {t(labels[s.kind])} · {t(labels[memberRole])}
          </T>
        </View>
      </View>
      {!configuring && !invited && (
        <Touch label={t('gSettings')} disabled={busy} onPress={openSettings}>
          <Icon name="menu" size={26} />
        </Touch>
      )}
    </View>
  )
  if (configuring || invited)
    return (
      <>
        {header}
        <ScrollView
          key={invited ? 'invitation' : 'settings'}
          scrollEnabled={!dragging}
          refreshControl={pull}
          contentContainerStyle={sheet}
          keyboardShouldPersistTaps="handled"
        >
          {!!s.description && <T>{s.description}</T>}
          {s.gate && (
            <View style={{ ...panel, backgroundColor: c.surface }}>
              <View style={row}>
                <T w={2} style={{ flex: 1 }}>
                  {t('gateTitle')} · {s.gate[1]}
                </T>
                <Touch
                  label={t('gateTitle')}
                  onPress={() => showDialog(t('gateTitle'), t('gateHelp'), [], 'info')}
                >
                  <Icon name="info" color={c.accent} />
                </Touch>
              </View>
              <T select size={13}>
                {s.gate[0]}
              </T>
            </View>
          )}
          {!owner && (
            <T size={14} color={c.muted}>
              {t('gOwner')} · {person(s.owner)} · {short(s.owner)}
            </T>
          )}
          {status}
          {invited ? (
            <>
              <T w={2}>{t('gInvited')}</T>
              <T>{s.channels.map((x) => '# ' + x.name).join('   ')}</T>
              {help('gRoleHelp')}
              {help('gLimits')}
              {action('gJoin', s.owner, respond(self!, 'accept'))}
              {action('decline', s.owner, respond(self!, 'decline'), true)}
            </>
          ) : (
            <>
              {owner && help('freeLocal')}
              {owner && (
                <IconChoice
                  t={t}
                  busy={busy}
                  value={s.nft ? undefined : s.avatar}
                  pick={(value) => {
                    run(async (active, save, current) => {
                      await save(setSpaceIcon(current, s, value))
                      if (active()) {
                        show('people')
                        choosePerson('')
                        report('gSaved')
                      }
                    }, 'gError')
                  }}
                />
              )}
              {owner && (
                <NFTChoice
                  watched={p.nftWatch ?? []}
                  t={t}
                  busy={busy}
                  value={s.nft}
                  account={p.account}
                  onPick={(nft) =>
                    run(async (active, save, current) => {
                      await save(setSpaceIcon(current, s, s.avatar ?? 0, nft))
                      if (active()) report('gSaved')
                    }, 'gError')
                  }
                />
              )}
              <MLSPanel
                key={s.id}
                p={p}
                s={s}
                t={t}
                busy={!canSend}
                run={run}
                switchMode={switchPlan.length ? () => confirmPlan('modeSwitch', switchPlan) : undefined}
              />
              {updates.length > 0 && (
                <Button
                  label={t('shareChanges') + ' · ' + updates.length}
                  disabled={!canSend}
                  onPress={() => confirmPlan('shareChanges', updates)}
                />
              )}
              {manageChannels && <View style={{ ...row, gap: 8 }}>{tabs}</View>}
              {!manageChannels || area === 'people' ? (
                <Rise key="members" style={{ gap: 15 }}>
                  {help('gRoleHelp')}
                  {owner ? (
                    <>
                      {roster.length > 0 && (
                        <Button
                          label={t('gUpdate') + ' · ' + roster.length}
                          disabled={!canSend}
                          onPress={() => confirmPlan('gUpdate', roster)}
                        />
                      )}
                      {outdated && help('gRosterNeeds')}
                      {!people.length && help('gNoContacts')}
                      {people
                        .filter((peer) => !peer.hidden || links.some((l) => l.member === peer.address))
                        .map((peer) => {
                          const a = peer.address,
                            l = links.find((x) => x.member === a)
                          const active = l?.status === 'active'
                          const needs = active && hasChanges(s, l)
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
                                  {needs ? ' · ' + t('gChanges') : ''}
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
                                  !hasChanges(s, selected)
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
                    self && (
                      <>
                        {listed(self).map(({ card, role }) => (
                          <View key={card.account} style={row}>
                            <Icon name="contacts" />
                            <T style={{ flex: 1 }}>{person(card.account)}</T>
                            <T color={c.muted}>{t(labels[role])}</T>
                          </View>
                        ))}
                        {action('gExit', s.owner, respond(self, 'leave'), true)}
                      </>
                    )
                  )}
                </Rise>
              ) : (
                <Rise key="channels" style={{ gap: 12 }}>
                  {(!owner || s.channels.length === 6) && channelHelp}
                  <ChannelOrder
                    key={JSON.stringify([s.owner, s.id, s.channels])}
                    channels={s.channels}
                    t={t}
                    busy={!canSend}
                    dragging={setDragging}
                    open={(name) => {
                      select(name)
                      configure(false)
                      report(undefined)
                    }}
                    save={(names) => {
                      if (owner && !links.some((l) => l.status !== 'closed')) {
                        run(async (active, save, current) => {
                          await save(localOrder(current, s, names))
                          if (active()) report('freeLocal')
                        }, 'gError')
                        return
                      }
                      try {
                        confirmPlan('gOrder', orderPlan(p, s, names))
                      } catch {
                        showDialog(t('gOrder'), t('gOrderWait'))
                      }
                    }}
                  />
                  {owner && s.channels.length < 6 && (
                    <View style={{ ...panel, backgroundColor: c.surface }}>
                      <T size={18} w={2}>
                        {t('gNewChannel')}
                      </T>
                      {field('gChannel', topic, rename, 28)}
                      {channelHelp}
                      <Options items={['talk', 'news'] as const} chosen={mode} set={change} t={t} />
                      {help('gShared')}
                      {help('freeLocal')}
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
                              show('people')
                            }
                          }, 'gError')
                        }}
                      />
                    </View>
                  )}
                </Rise>
              )}
              {help('gLimits')}
            </>
          )}
        </ScrollView>
      </>
    )
  const locked = new Set<string>()
  const visibleEntries = entries
    .filter((x) => ballotOf(x)?.[0] !== 'vote' || !('ledger' in x))
    .map((x) => {
      const e = x.event
      if (e?.kind !== 'space' || e.action !== 'post') return x
      if (e.ballot?.[0] === 'vote') return { ...x, event: { ...e, body: t('pollVote') } }
      if (!e.mls) return x
      const text = remembered(p, s, e, 'from' in x ? x.from : p.account)
      if (!text && 'ledger' in x && x.from !== p.account) locked.add(x.hash)
      return { ...x, event: { ...e, body: text ?? '🔒 MLS' } }
    })

  const empty = activeLinks.length
    ? 'gShared'
    : links.some((x) => x.status === 'invited')
      ? 'gWaiting'
      : 'gNoMembers'
  return (
    <>
      {header}
      <View style={{ borderBottomWidth: 1, borderColor: c.surface }}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          ref={rail}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingHorizontal: 12, gap: 6 }}
        >
          {s.channels.map((ch) => {
            const selected = ch.name === currentChannel.name
            return (
              <View
                key={ch.name}
                onLayout={(e) => {
                  if (selected)
                    rail.current?.scrollTo({ x: Math.max(0, e.nativeEvent.layout.x - 12), animated: false })
                }}
              >
                <Touch
                  selected={selected}
                  label={ch.name + ' · ' + t(labels[ch.mode])}
                  disabled={busy}
                  onPress={() => {
                    select(ch.name)
                    report(undefined)
                  }}
                  style={{ paddingHorizontal: 12 }}
                >
                  <View style={row}>
                    <T color={selected ? c.accent : c.muted} w={selected ? 2 : 1} size={15}>
                      # {ch.name}
                    </T>
                    {!!counts.get(ch.name) && <UnreadBadge count={counts.get(ch.name)!} />}
                  </View>
                </Touch>
                {selected && (
                  <Rise
                    style={{
                      height: 3,
                      position: 'absolute',
                      bottom: 0,
                      left: 6,
                      right: 6,
                      backgroundColor: c.accent,
                      borderRadius: 2,
                    }}
                  />
                )}
              </View>
            )
          })}
        </ScrollView>
      </View>
      <GroupThread
        menu={menu}
        key={JSON.stringify([s.owner, s.id, currentChannel.name, mls.live?.group, mls.live?.epoch])}
        account={p.account}
        channel={currentChannel}
        role={memberRole}
        t={t}
        person={person}
        count={counts.get(currentChannel.name) ?? 0}
        messages={visibleEntries}
        mls={useMLS}
        hasKey={!!mls.live}
        locked={locked}
        openMLS={(hash, failed) =>
          run(async (active, save, current) => {
            try {
              const next = await openPost(current, s, hash, runMLS)
              if (active()) await save(next)
            } catch {
              if (active()) failed()
            }
          }, 'mlsProblem')
        }
        polls={polls}
        ballot={publish}
        space={s}
        routes={routes}
        empty={self?.roster && self.roster.parts.length !== self.roster.pages ? undefined : empty}
        configure={openSettings}
        preparing={preparing}
        outbox={
          <OutboxLane
            p={p}
            scope={scope}
            box={box}
            t={t}
            busy={busy}
            run={run}
            failure={useMLS ? 'mlsProblem' : 'gPaused'}
            deliver={(message, active, save, current) =>
              deliverPlan(recheckPlan(current, s, currentChannel.name, message), active, save, current)
            }
          />
        }
        canQueue={canQueue}
        text={body}
        compose={compose}
        busy={busy}
        canSend={canPublish && !outdated && !roster.length}
        visible={visible}
        pull={pull}
        status={status}
        publish={publish}
      />
    </>
  )
}
