import React, { useState, useEffect, useContext } from 'react'
import { View, Switch } from 'react-native'
import type { Tr } from './workspace'
import type { Profile } from './core'
import { Touch, Colors, Icon } from './motion'
import { Button, T, row } from './ui'
import { DialogContext, toneColor } from './dialog'
import { avatarSession } from './avatarCache'
import { publicAvatarId } from './nfts'
import { Artwork, NFTChoice } from './NFTChoice'
import { network, type Active, type Save, publishIdentity } from './transport'
import { realm, privateMode, walletId, requireWallet } from './realms'
import { cleared, readPublic, publicStatus, type PublicIdentity, type Changes } from './publicProfile'
import type { Key } from './i18n'
import { visibility, toggleField } from './profileVisibility'
import { conversations, displayContact, needsPublicProfile } from './social'

// Only visible, verified contacts. Keep reads bounded and scoped to the current wallet.
function usePublished(
  p: Profile,
  addresses: string[],
  revision = '',
  mode: 'contacts' | 'avatar' | 'editor' = 'contacts'
) {
  const avatarOnly = mode === 'avatar'
  const session = avatarSession()
  React.useSyncExternalStore(session.disk.subscribe, session.disk.snapshot)
  const cache = mode === 'editor' ? undefined : session.published
  const scope = walletId(p) + ':' + revision
  const ids = addresses.filter((a) => a && !p.blocked?.includes(a)).join(',')
  const initial = React.useMemo(() => {
    const people: Record<string, PublicIdentity> = {}
    if (cache && ids) {
      for (const address of ids.split(',')) {
        const item = cache.get(mode + ':' + address)
        if (item) people[address] = item
      }
    }
    return people
  }, [cache, ids, mode, scope])
  const [data, set] = useState({ scope, people: initial })
  useEffect(() => {
    const list = ids ? ids.split(',') : []
    if (!list.length) return
    let live = true,
      running = false
    const active = () => {
      try {
        requireWallet(p)
        return live && session === avatarSession()
      } catch {
        return false
      }
    }
    const people = { ...initial }
    async function refresh() {
      if (running || !active()) return
      running = true
      const queue = list.slice()
      async function read() {
        while (active() && queue.length) {
          const address = queue.shift()!
          const key = mode + ':' + address
          try {
            const item = await network(
              active,
              (call, n) => readPublic(call, n, address, realm(p), people[address], avatarOnly),
              true
            )
            if (active()) {
              people[address] = item
              cache?.remember(key, item)
              if (cache) session.disk.record(key, item.token)
            }
          } catch {
            if (!cache?.get(key)) delete people[address]
          }
          if (active()) set({ scope, people: { ...people } })
        }
      }
      await Promise.all(Array.from({ length: Math.min(3, list.length) }, read))
      running = false
    }
    void refresh()
    const timer = setInterval(refresh, 60000)
    return () => {
      live = false
      clearInterval(timer)
    }
  }, [ids, scope, initial, avatarOnly, mode, cache, session])
  const results = scope === data.scope ? data.people : initial
  if (!cache) return results
  const visible = { ...results }
  for (const address of addresses) {
    if (visible[address] || p.blocked?.includes(address)) continue
    const token = session.disk.get(mode + ':' + address)
    // Render only. This placeholder never enters the editor or the validated history cursor.
    if (token) visible[address] = { token, locator: token.id, sequence: 0, partial: true }
  }
  return visible
}
export function SelfAvatar({ p, children, size }: { p: Profile; children: React.ReactNode; size: number }) {
  const self = usePublished(p, [p.account], p.publicJob?.hash, 'avatar')[p.account]
  return self?.token ? <Artwork token={self.token} size={size} /> : <>{children}</>
}
export function useContacts(p: Profile, only?: string) {
  const base = React.useMemo(() => conversations(p), [p])
  const contacts = base.filter((x) => (only !== undefined ? x.address === only : !x.hidden))
  const people = usePublished(
    p,
    contacts.filter(needsPublicProfile).map((x) => x.address)
  )
  return contacts.map((x) => displayContact(x, people[x.address]))
}
type Props = {
  p: Profile
  t: Tr
  busy: boolean
  run: (fn: (active: Active, save: Save, p: Profile) => Promise<void>) => void
}
export function PublicPanel({ p, t, busy, run }: Props) {
  const c = useContext(Colors)
  const [expanded, toggle] = useState(false),
    [rev, reload] = useState(0),
    [status, say] = useState<Key>()
  const self = usePublished(p, [p.account], String(rev) + (p.publicJob?.hash ?? ''), 'editor')[p.account]
  function check() {
    run(async (active, save, current) => {
      if (!current.publicJob) return
      const result = await network(
        active,
        (call, n, range) => publicStatus(call, current, n, range.low),
        true
      )
      if (!active()) return
      if (result !== 'pending') await save({ ...current, publicJob: undefined })
      if (active()) {
        say(result === 'synced' ? 'publicDone' : result === 'pending' ? 'pending' : 'publicFailed')
        reload((n) => n + 1)
      }
    })
  }
  function publish(change: Changes) {
    if (!self) return
    run(async (active, save, current) => {
      say(undefined)
      await publishIdentity(current, self, change, active, save)
      if (active()) toggle(true)
    })
  }
  return (
    <View style={{ gap: 10, borderRadius: 18, padding: 14, backgroundColor: c.surface }}>
      <Touch style={row} label={t('publicTitle')} onPress={() => toggle(!expanded)}>
        {self?.token ? <Artwork token={self.token} size={44} /> : <Icon name="network" color={c.accent} />}
        <View style={{ flex: 1, gap: 4 }}>
          <T w={2}>{t('publicTitle')}</T>
          <T color={c.accent} size={13}>
            {realm(p)}
            {self?.fields?.name ? ' · ' + self.fields.name : ''}
          </T>
        </View>
        <Icon name={expanded ? 'close' : 'go'} />
      </Touch>
      {!!p.publicJob ? (
        <>
          <T>{t('pending')}</T>
          <Button alt label={t('publicCheck')} onPress={check} disabled={busy} />
        </>
      ) : (
        <>
          {!!status && (
            <T color={status === 'publicFailed' ? toneColor(c, 'danger') : c.accent}>{t(status)}</T>
          )}
          {expanded &&
            (!self ? (
              <>
                <T>{t('publicLoading')}</T>
                <Button alt label={t('retry')} onPress={() => reload((n) => n + 1)} />
              </>
            ) : self.sequence === 0 ? (
              <>
                <T>{t('publicInactive')}</T>
                <Button alt label={t('retry')} onPress={() => reload((n) => n + 1)} />
              </>
            ) : p.mainnet && !privateMode ? (
              <T>{t('mainReadOnly')}</T>
            ) : (
              <Selection
                key={walletId(p) + self.sequence}
                current={self}
                p={p}
                t={t}
                busy={busy}
                publish={publish}
              />
            ))}
        </>
      )}
    </View>
  )
}
function Selection({
  current,
  p,
  t,
  busy,
  publish,
}: {
  current: PublicIdentity
  p: Profile
  t: Tr
  busy: boolean
  publish: (input: Changes) => void
}) {
  const c = useContext(Colors)
  const dialog = useContext(DialogContext)
  const warning = toneColor(c, 'warning')
  const [pin, pick] = useState<string>(),
    [remove, clear] = useState(false)
  const [name, setName] = useState(current.fields?.name ?? ''),
    [bio, setBio] = useState(current.fields?.bio ?? '')
  const pinned = current.locator !== cleared
  const fields =
    name !== (current.fields?.name ?? '') || bio !== (current.fields?.bio ?? '') ? { name, bio } : undefined
  const next = remove ? cleared : publicAvatarId(pin)
  const locator = next !== current.locator ? next : undefined
  const waiting = !!(p.trustJob || p.vaultJob || p.pending || p.groupQueue?.length)
  function field(
    label: 'displayName' | 'publicBio',
    text: string,
    local: string | undefined,
    set: (s: string) => void
  ) {
    const previous = (label === 'displayName' ? current.fields?.name : current.fields?.bio) ?? ''
    const state = visibility(previous, text, current.partial)
    return (
      <View style={{ gap: 4 }}>
        <View style={row}>
          <View style={{ flex: 1, gap: 4 }}>
            <T w={2}>{t(label)}</T>
            <T>{text || previous || local || t('publicEdit')}</T>
            <T size={13} color={text || previous ? warning : c.muted}>
              {t(state)}
            </T>
          </View>
          <Switch
            accessibilityLabel={t(label) + ' · ' + t(state)}
            value={!!text}
            disabled={busy || (!text && !local && !previous)}
            trackColor={{ true: warning }}
            onValueChange={(v) => set(toggleField(v, previous, local))}
          />
        </View>
        {!!text && !!local && text !== local && (
          <Touch label={t('publicUpdate')} onPress={() => set(local)}>
            <T color={c.accent}>
              {t('publicUpdate')} · {local}
            </T>
          </Touch>
        )}
      </View>
    )
  }
  return (
    <>
      <View style={row}>
        <Icon name="warning" size={18} color={warning} />
        <T size={14} w={2} style={{ flex: 1 }} color={warning}>
          {t('publicHelp')}
        </T>
        <Touch
          label={t('privacyInfo')}
          onPress={() => dialog(t('privacyInfo'), t('privacyDetails'), [], 'info')}
        >
          <Icon name="info" color={c.accent} />
        </Touch>
      </View>
      {current.partial && <T color={toneColor(c, 'warning')}>{t('publicPartial')}</T>}
      {field('displayName', name, p.persona?.name, setName)}
      {field('publicBio', bio, p.persona?.bio, setBio)}
      <T w={2}>{t('publicPin')}</T>
      <T size={13} color={pinned || pin ? warning : c.muted}>
        {t('pinPrivacy')}
      </T>
      {pinned && (
        <>
          {!current.token && <T color={toneColor(c, 'warning')}>{t('publicUnknown')}</T>}
          <T select size={12}>
            {current.locator}
          </T>
          <Touch
            label={t('publicRemove')}
            onPress={() => {
              pick(undefined)
              clear(!remove)
            }}
          >
            <T color={toneColor(c, 'danger')}>{t(remove ? 'cancel' : 'publicRemove')}</T>
          </Touch>
          {remove && <T color={warning}>{t('fieldWillRemove')}</T>}
        </>
      )}
      <NFTChoice
        t={t}
        busy={busy}
        account={p.account}
        value={pin}
        onPick={(value) => {
          clear(false)
          pick(value)
        }}
      />
      {waiting && <T>{t('pending')}</T>}
      <Button
        label={t('publicReview')}
        disabled={busy || waiting || (!fields && !locator)}
        onPress={() => publish({ fields, locator })}
      />
    </>
  )
}
