import React, { useContext, useState, useMemo, useRef, useEffect } from 'react'
import {
  Alert,
  NativeModules,
  PermissionsAndroid,
  Platform,
  View,
  FlatList,
  ScrollView,
  TextInput,
  Keyboard,
} from 'react-native'
import Svg, { Path } from 'react-native-svg'
import qrcode from 'qrcode-generator'
import { utf8 } from '@scure/base'
import type { Profile, Peer, Words, SocialEvent } from './core'
import { Avatar } from './avatar'
import type { Destination } from './inbox'
import {
  avatars as avatarNames,
  link,
  short,
  conversations,
  aliasFor,
  setAlias,
  toggleBlock,
  searchHistory,
  timeline,
  canEdit,
  type ThreadEntry,
} from './social'
import type { Tr } from './workspace'
import { Colors, Rise, Icon, Touch, Reduced, font } from './motion'
import { Button, Input, T, row, spread } from './ui'
import { entropy } from './device'
import { activate, maxBytes, mine, parseCode, publicCode } from './envelope'
import { fund, funded, send, sync, type Active, type Save } from './transport'
import type { Key } from './i18n'

import { BackupFields, readyWords } from './backup'
import { Bubble, Pulse, type Entry } from './bubble'
import { reconstruct, Mismatch } from './recovery'
import type { InboxState } from './watch'

type Task = (active: Active, save: Save, current: Profile) => Promise<void>
type Props = {
  destination: Destination
  p: Profile
  t: Tr
  busy: boolean
  visible: (address?: string) => void
  inbox: InboxState
  error?: Key
  run: (task: Task, error: Key) => void
}
function QR({ code }: { code: string }) {
  const { path, size } = useMemo(() => {
    const qr = qrcode(0, 'M')
    qr.addData(code, 'Byte')
    qr.make()
    const n = qr.getModuleCount()
    let path = ''
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) if (qr.isDark(y, x)) path += 'M' + x + ' ' + y + 'h1v1h-1z'
    return { path, size: n + 8 }
  }, [code])
  return (
    <View style={{ backgroundColor: '#fff', alignSelf: 'center', borderRadius: 12, overflow: 'hidden' }}>
      <Svg width={240} height={240} viewBox={'-4 -4 ' + size + ' ' + size}>
        <Path d={path} fill="#101820" />
      </Svg>
    </View>
  )
}
async function scan() {
  if (Platform.OS === 'android') {
    const result = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.CAMERA)
    if (result !== PermissionsAndroid.RESULTS.GRANTED) throw Error()
  }
  return NativeModules.XavuoDevice.scan() as Promise<string | null>
}

const blank = { mnemonic: '', passphrase: '' }
const contactMessages = (p: Profile, account: string) =>
  (p.letters ?? []).filter((x) => x.from === account || x.to === account)
const sheet = { padding: 20, gap: 16, flexGrow: 1 }
export function Chat({ visible, p, t, busy, run, inbox, error, destination }: Props) {
  const c = useContext(Colors),
    reduce = useContext(Reduced)
  const [words, change] = useState<Words>(blank)
  const [page, setPage] = useState<'chat' | 'link' | 'details' | 'restore' | 'review'>(
    destination.reviewProfile ? 'review' : destination.pin ? 'chat' : 'link'
  )
  const [code, write] = useState(''),
    [text, compose] = useState(''),
    [selected, select] = useState(destination.pin ?? '')
  const [candidate, review] = useState<Peer>(),
    [status, say] = useState<Key>()
  const [progress, setProgress] = useState<number>(),
    [report, setReport] = useState<{ found: number; missing: number; reached: boolean }>()
  const [sending, dispatch] = useState(false)
  const peers = p.peers ?? [],
    peer = peers.find((x) => x.pin === selected) ?? peers[0]
  const address = peer?.card.account
  const [expected, expect] = useState(destination.expected)
  const [alias, editAlias] = useState<string>()
  const contact = useMemo(() => conversations(p).find((x) => x.address === address), [p, address])
  const list = useRef<FlatList<Entry>>(null)
  const [search, find] = useState<string>()
  const [typing, focus] = useState(false)
  const [revision, inspectRevision] = useState<ThreadEntry>()
  const [replacement, revise] = useState('')
  const [away, scrolling] = useState(false)
  useEffect(() => {
    if (page === 'chat' && address && !away && search === undefined && !revision) {
      visible(address)
      return () => visible()
    }
  }, [page, address, away, search, revision, visible])
  const history = useMemo(() => {
    const saved = timeline(contactMessages(p, address)).reverse()
    if (search !== undefined) return searchHistory(saved, search)
    const entries: Entry[] = saved
    if (p.trouble && p.trouble.event?.kind !== 'space' && p.trouble.to === address) entries.unshift(p.trouble)
    if (p.pending && p.pending.event?.kind !== 'space' && p.pending.to === address) entries.unshift(p.pending)
    return entries
  }, [p.letters, p.pending, p.trouble, address, search])
  const keyOf = (x: Entry) => x.hash
  const [unseen, notify] = useState(false)
  const last = history[0]?.hash
  const before = useRef(last)
  const arriving = last !== before.current ? last : undefined
  useEffect(() => {
    if (last !== before.current && away && history[0]?.to === p.account) notify(true)
    before.current = last
  }, [history, away, last, p.account])
  const size = useMemo(() => {
    try {
      return utf8.decode(text).length
    } catch {
      return maxBytes + 1
    }
  }, [text])
  const hint = (v: Key) => (
    <T size={14} color={c.muted}>
      {t(v)}
    </T>
  )
  const panel = { padding: 16, borderRadius: 18, backgroundColor: c.surface, gap: 12 }
  const label = (v: Key) => (
    <T size={24} w={2} style={{ flexShrink: 1 }}>
      {t(v)}
    </T>
  )
  const notice = error || status
  const feedback = (
    <View accessibilityLiveRegion="polite">
      {busy ? (
        hint('wait')
      ) : notice ? (
        <T color={c.accent} size={14}>
          {t(notice)}
        </T>
      ) : null}
    </View>
  )
  const back = (
    <Touch
      disabled={busy}
      label={t('back')}
      onPress={() => {
        setPage('chat')
        inspectRevision(undefined)
        revise('')
        editAlias(undefined)
        change(blank)
        say(undefined)
        review(undefined)
        write('')
        setReport(undefined)
        setProgress(undefined)
      }}
      style={{ ...row, alignSelf: 'flex-start' }}
    >
      <Icon name="back" color={c.accent} />
      <T color={c.accent} w={1}>
        {t('direct')}
      </T>
    </Touch>
  )
  function confirm(action: Key, detail: Key, task: Task, destination: string) {
    Keyboard.dismiss()
    const notice = action === 'shareProfile' || action === 'invite' ? t('warn') + '\n\n' : ''
    Alert.alert(t(action), notice + t(detail) + '\n\n' + destination, [
      { text: t('cancel'), style: 'cancel' },
      {
        text: t(action),
        onPress: () => {
          say(undefined)
          run(task, 'netError')
        },
      },
    ])
  }
  const faucet = (
    <Button
      alt
      disabled={busy}
      label={t('faucet')}
      onPress={() =>
        confirm(
          'faucet',
          'fundHelp',
          async (active) => {
            if (await funded(p.account, active)) {
              if (active()) say('funded')
              return
            }
            await fund(p.account, active)
            if (active()) say('sentRequest')
          },
          p.account
        )
      }
    />
  )
  function inspect(useCamera: boolean) {
    review(undefined)
    run(async (active) => {
      const value = useCamera ? await scan() : code
      if (!active() || !value) return
      const contact = parseCode(value)
      link(p, contact, expected)
      review(contact)
    }, 'wrong')
  }
  function refresh(mode: 'latest' | 'older' | 'rebuild', retry = false): Task {
    return async (active, save, current) => {
      if (retry && (!current.pending || current.pending.hash !== p.pending?.hash)) return
      const result = await sync(current, active, retry, mode)
      await save(result.profile)
      if (active()) say(result.more && result.outcome === 'synced' ? 'partial' : result.outcome)
    }
  }
  if (!p.keys)
    return (
      <ScrollView contentContainerStyle={sheet} keyboardShouldPersistTaps="handled">
        {label('enable')}
        {hint('old')}
        {hint('local')}
        <BackupFields words={words} change={change} t={t} />
        <Button
          label={t('enable')}
          disabled={busy || !readyWords(words)}
          onPress={() =>
            run(async (_, save, current) => {
              await save(await activate(current, words))
              change(blank)
            }, 'invalid')
          }
        />
        {feedback}
      </ScrollView>
    )
  if (!peer || page === 'link') {
    const self = publicCode(mine(p))
    return (
      <ScrollView key="link" contentContainerStyle={sheet} keyboardShouldPersistTaps="handled">
        {peer && !!selected && back}
        {expected && (
          <View style={panel}>
            {hint('quarantine')}
            <T select>{expected}</T>
          </View>
        )}
        {candidate ? (
          <Rise style={panel}>
            {hint('address')}
            <T select>{candidate.card.account}</T>
            {hint('fingerprint')}
            <T select w={2} color={c.accent}>
              {candidate.pin.match(/.{4}/g)?.join(' ')}
            </T>
            {hint('linkHelp')}
            <Button
              label={t(
                expected || p.requests?.some((x) => x.from === candidate.card.account)
                  ? 'acceptRequest'
                  : 'match'
              )}
              disabled={busy}
              icon="check"
              onPress={() =>
                run(async (active, save, current) => {
                  await save(link(current, candidate, expected))
                  if (active()) {
                    expect(undefined)
                    select(candidate.pin)
                    setPage('chat')
                    review(undefined)
                    write('')
                    compose('')
                    say(undefined)
                  }
                }, 'wrong')
              }
            />
            <Button label={t('cancel')} alt disabled={busy} onPress={() => review(undefined)} />
          </Rise>
        ) : (
          <>
            {expected && (
              <Button label={t('scan')} disabled={busy} onPress={() => inspect(true)} icon="contacts" />
            )}
            <T w={2}>{t('myCode')}</T>
            <QR code={self} />
            <T color={c.accent} size={14} w={1} style={{ textAlign: 'center' }}>
              {p.pin.match(/.{4}/g)?.join(' ')}
            </T>
            {hint('linkHelp')}
            {!expected && (
              <Button label={t('scan')} disabled={busy} onPress={() => inspect(true)} icon="contacts" />
            )}
            <View style={panel}>
              {hint('manual')}
              <T size={12} select>
                {self}
              </T>
              <Input
                placeholder={t('manual')}
                accessibilityLabel={t('manual')}
                value={code}
                maxLength={151}
                onChangeText={write}
              />
              <Button label={t('next')} alt disabled={busy || !code} onPress={() => inspect(false)} />
            </View>
          </>
        )}

        {!candidate && faucet}
        {feedback}
      </ScrollView>
    )
  }
  if (page === 'restore')
    return (
      <ScrollView key="restore" contentContainerStyle={sheet} keyboardShouldPersistTaps="handled">
        {back}
        {label('checkBackup')}
        {hint('backupHelp')}
        {!report && !busy && (
          <>
            <BackupFields words={words} t={t} change={change} />
            <Button
              label={t('checkBackup')}
              icon="recover"
              disabled={!readyWords(words)}
              onPress={() => {
                Keyboard.dismiss()
                run(async (active, _, current) => {
                  change(blank)
                  setProgress(0)
                  say(undefined)
                  try {
                    const check = await reconstruct(words, current.pin, peer, active, (n) => {
                      if (active()) setProgress(n)
                    })
                    const hashes = new Set(check.letters.map((x) => x.hash))
                    const missing = contactMessages(current, address).filter(
                      (x) => !hashes.has(x.hash)
                    ).length
                    if (active()) setReport({ found: hashes.size, missing, reached: check.coverage.origin })
                  } catch (e) {
                    if (active()) say(e instanceof Mismatch ? 'noBackup' : 'readFailure')
                  }
                }, 'readFailure')
              }}
            />
          </>
        )}
        {busy && progress !== undefined && (
          <T color={c.accent}>
            {t('recovered')} · {progress}
          </T>
        )}
        {report && (
          <Rise style={panel}>
            <Icon
              name={report.missing || !report.reached ? 'network' : 'shield'}
              color={c.accent}
              size={34}
            />
            <T w={2}>
              {t('recovered')} · {report.found}
            </T>
            <T>
              {t('missing')} · {report.missing}
            </T>
            {hint(report.reached ? 'reached' : 'partial')}
          </Rise>
        )}
        {feedback}
      </ScrollView>
    )
  const avatar = contact?.persona?.avatar ?? parseInt(peer.pin.slice(0, 2), 16) % 6
  const share = (event: SocialEvent) => {
    const profile = event.kind === 'profile'
    confirm(
      profile ? 'shareProfile' : 'invite',
      profile ? 'shareHelp' : 'inviteHelp',
      async (active, save, current) => {
        await send(current, peer, event, entropy, active, save)
        if (active()) {
          say(undefined)
          setPage('chat')
        }
      },
      (event.kind === 'profile'
        ? event.value.name + ' · ' + t(avatarNames[event.value.avatar]) + '\n' + event.value.bio + '\n\n'
        : '') + address
    )
  }
  const blocked = contact?.sharing === 'contactBlocked'
  const canShare =
    !!p.persona && !busy && !p.pending && !p.vaultJob && !blocked && contact?.sharing !== 'profileCurrent'
  const reviewProfile = () => {
    focus(false)
    say(undefined)
    setPage('review')
  }
  if (page === 'review' && p.persona && contact)
    return (
      <ScrollView key="review" contentContainerStyle={sheet}>
        {back}
        {label('shareProfile')}
        <Rise style={panel}>
          <View style={row}>
            <Avatar index={p.persona.avatar} size={62} />
            <View style={{ flex: 1, gap: 4 }}>
              {hint('profile')}
              <T w={2} size={19}>
                {p.persona.name}
              </T>
            </View>
          </View>
          {!!p.persona.bio && <T>{p.persona.bio}</T>}
          <T size={14} color={c.accent}>
            {t(contact.sharing)}
          </T>
          {contact.published && contact.sharing !== 'profileCurrent' && (
            <>
              {hint('profileHistory')}
              <View style={row}>
                <Avatar index={contact.published.avatar} size={38} />
                <View style={{ flex: 1 }}>
                  <T>{contact.published.name}</T>
                  {!!contact.published.bio && (
                    <T size={13} color={c.muted}>
                      {contact.published.bio}
                    </T>
                  )}
                </View>
              </View>
            </>
          )}
        </Rise>
        <View style={panel}>
          {hint('recipientChat')}
          <T w={2}>{contact.name}</T>
          <T size={14} select>
            {address}
          </T>
        </View>
        {p.pending && hint('pending')}
        {contact.sharing === 'profileCurrent' ? (
          hint('receipt')
        ) : (
          <Button
            disabled={!canShare}
            label={t('shareProfile')}
            icon="go"
            onPress={() => share({ kind: 'profile', value: p.persona! })}
          />
        )}
        {feedback}
      </ScrollView>
    )
  if (revision) {
    const editable = revision.from === p.account && !blocked
    const fits = canEdit(revision.hash, replacement)
    return (
      <ScrollView key="revision" keyboardShouldPersistTaps="handled" contentContainerStyle={sheet}>
        {back}
        {label('revisions')}
        {editable && (
          <>
            <Input
              value={replacement}
              onChangeText={revise}
              accessibilityLabel={t('editMessage')}
              multiline
              maxLength={maxBytes}
            />
            {hint(replacement.trim() && !fits ? 'shorten' : 'editHelp')}
            <Button
              icon="check"
              label={t('editMessage')}
              disabled={busy || !!p.pending || !!p.vaultJob || !fits || replacement === revision.text}
              onPress={() =>
                confirm(
                  'editMessage',
                  'warn',
                  async (active, save, current) => {
                    await send(
                      current,
                      peer,
                      { kind: 'edit', previous: revision.hash, text: replacement },
                      entropy,
                      active,
                      save
                    )
                    if (active()) {
                      inspectRevision(undefined)
                      revise('')
                      find(undefined)
                      setPage('chat')
                    }
                  },
                  address
                )
              }
            />
            {feedback}
          </>
        )}
        {[...(revision.versions ?? [revision])].reverse().map((v) => (
          <View key={v.hash} style={panel}>
            <T size={13} color={c.accent}>
              {t('valid')} #{v.ledger}
            </T>
            <T select>{v.text}</T>
          </View>
        ))}
        {revision.conflicts?.map((v) => (
          <View key={v.hash} style={panel}>
            <T size={13} color={c.accent}>
              {t('conflict')} #{v.ledger}
            </T>
            <T select>{v.text}</T>
          </View>
        ))}
      </ScrollView>
    )
  }
  const requestButton = (
    <Button
      label={t('invite')}
      alt
      icon="contacts"
      disabled={busy || !!p.pending || !!p.vaultJob || blocked}
      onPress={() => share({ kind: 'request' })}
    />
  )
  const coverage = p.coverage
  const readOlder = coverage && !coverage.origin && !coverage.gap
  if (page === 'details')
    return (
      <ScrollView key="details" contentContainerStyle={sheet}>
        {back}
        {label('details')}
        <Rise style={panel}>
          <View style={row}>
            <Avatar index={avatar} size={62} />
            <View style={{ flex: 1, gap: 4 }}>
              <T w={2} size={18}>
                {contact?.name ?? short(address)}
              </T>
              {contact?.persona && (
                <T color={c.muted} size={13}>
                  {t('profileLabel')} · {contact.persona.name}
                </T>
              )}
            </View>
          </View>
          {!!contact?.persona?.bio && <T>{contact.persona.bio}</T>}
          {hint('address')}
          <T size={14} select>
            {address}
          </T>
          {hint('fingerprint')}
          <T size={14} color={c.accent} select>
            {peer.pin.match(/.{4}/g)?.join(' ')}
          </T>
        </Rise>
        {alias === undefined ? (
          <Button alt label={t('editAlias')} onPress={() => editAlias(aliasFor(p, address) ?? '')} />
        ) : (
          <Rise style={{ gap: 12 }}>
            <Input
              placeholder={t('alias')}
              accessibilityLabel={t('alias')}
              value={alias}
              onChangeText={editAlias}
              maxLength={80}
            />
            {hint('aliasHelp')}
            <Button
              label={t('save')}
              disabled={busy}
              onPress={() =>
                run(async (active, save, current) => {
                  await save(setAlias(current, address, alias))
                  if (active()) editAlias(undefined)
                }, 'storage')
              }
            />
            <Button alt label={t('cancel')} onPress={() => editAlias(undefined)} />
          </Rise>
        )}
        {p.persona && contact ? (
          <>
            <T color={c.accent} size={14}>
              {t(contact.sharing)}
            </T>
            {!blocked && (
              <Button
                label={t(contact.sharing === 'profileCurrent' ? 'profileHistory' : 'shareProfile')}
                icon="contacts"
                disabled={busy}
                onPress={reviewProfile}
              />
            )}
          </>
        ) : (
          hint('showProfile')
        )}
        <Button
          alt
          icon="search"
          label={t('searchChat')}
          disabled={busy}
          onPress={() => {
            find('')
            setPage('chat')
          }}
        />
        <Button
          alt
          icon="lock"
          label={t(blocked ? 'unblock' : 'block')}
          disabled={busy || p.pending?.to === address}
          onPress={() =>
            Alert.alert(t(blocked ? 'unblock' : 'block'), t('blockHelp') + '\n\n' + address, [
              { text: t('cancel'), style: 'cancel' },
              {
                text: t(blocked ? 'unblock' : 'block'),
                onPress: () =>
                  run(async (active, save, current) => {
                    if (!!current.blocked?.includes(address) !== blocked) return
                    await save(toggleBlock(current, address))
                    if (active()) setPage('chat')
                  }, 'storage'),
              },
            ])
          }
        />
        {!history.some((x) => 'ledger' in x) && requestButton}
        <Button
          alt
          label={t('myCode')}
          icon="contacts"
          disabled={busy || !!text}
          onPress={() => {
            setPage('link')
            say(undefined)
          }}
        />
        <View style={panel}>
          <T w={2}>XRPL Testnet</T>
          {hint('receipt')}
          {coverage && (
            <>
              <T size={14}>
                {t('range')} · {coverage.low} – {coverage.high}
              </T>
              {hint(coverage.origin ? 'reached' : coverage.gap ? 'gap' : 'partial')}
            </>
          )}
          {p.pending && (
            <>
              <T w={1}>
                {t('pending')} · {short(p.pending.to)}
              </T>
              <T size={12} select>
                {p.pending.hash}
              </T>
            </>
          )}
        </View>
        <Button
          alt
          label={t('restoreChat')}
          disabled={busy}
          icon="recover"
          onPress={() => run(refresh('rebuild'), 'readFailure')}
        />
        <Button
          alt
          label={t('checkBackup')}
          disabled={busy}
          icon="shield"
          onPress={() => {
            setPage('restore')
            say(undefined)
          }}
        />
        {faucet}
        {feedback}
      </ScrollView>
    )
  const goLatest = () => {
    notify(false)
    list.current?.scrollToOffset({ offset: 0, animated: !reduce })
  }
  const pending = p.pending
  const trouble = p.trouble?.to === address ? p.trouble : undefined
  const live = inbox === 'live' || inbox === 'catchingUp'
  const canSend = !p.vaultJob && !blocked && !busy && !pending && !!text.trim() && size <= maxBytes
  function publish() {
    if (!canSend) return
    const deliver: Task = async (active, save, current) => {
      dispatch(true)
      try {
        await send(current, peer, text, entropy, active, async (next) => {
          await save(next)
          if (active()) {
            compose('')
            goLatest()
          }
        })
      } finally {
        if (active()) dispatch(false)
      }
    }
    if (p.quickSend) {
      say(undefined)
      run(deliver, 'netError')
    } else confirm('publish', 'warn', deliver, address)
  }
  return (
    <View style={{ flex: 1 }}>
      <View
        style={{
          ...row,
          paddingHorizontal: 18,
          paddingBottom: 10,
          borderBottomWidth: 1,
          borderColor: c.surface,
          gap: 8,
        }}
      >
        <View style={{ flex: 1 }}>
          <Touch
            label={t('details')}
            disabled={busy}
            onPress={() => {
              say(undefined)
              focus(false)
              setPage('details')
            }}
            style={{ ...row, justifyContent: 'flex-start' }}
          >
            <Rise key={avatar}>
              <Avatar index={avatar} size={46} />
            </Rise>
            <View style={{ flex: 1, gap: 3 }}>
              <T size={16} w={2} limit={1}>
                {contact?.name ?? short(address)}
              </T>
              {contact?.sharedName && (
                <T size={13} limit={1} color={c.muted}>
                  {t('profileLabel')} · {contact.sharedName}
                </T>
              )}
              <View style={{ ...row, gap: 4 }}>
                <Pulse active={live} />
                <T size={12} limit={1} color={live ? c.accent : c.muted} style={{ flexShrink: 1 }}>
                  {contact?.name !== short(address) ? '…' + address.slice(-5) + ' · ' : ''}Testnet ·{' '}
                  {t(inbox)}
                </T>
              </View>
            </View>
          </Touch>
        </View>
        <Touch label={t('sync')} disabled={busy} onPress={() => run(refresh('latest'), 'readFailure')}>
          <Icon name="recover" color={c.muted} />
        </Touch>
        <Touch
          label={t('details')}
          disabled={busy}
          onPress={() => {
            say(undefined)
            focus(false)
            setPage('details')
          }}
        >
          <Icon name="more" />
        </Touch>
      </View>
      {search !== undefined ? (
        <View style={{ ...row, padding: 10 }}>
          <View style={{ flex: 1 }}>
            <Input
              autoFocus
              accessibilityLabel={t('searchChat')}
              placeholder={t('searchChat')}
              maxLength={120}
              value={search}
              onChangeText={find}
            />
          </View>
          <Touch
            label={t('cancel')}
            onPress={() => {
              Keyboard.dismiss()
              find(undefined)
              notify(false)
              scrolling(false)
            }}
          >
            <Icon name="close" />
          </Touch>
        </View>
      ) : !typing && contact && ['profileChanged', 'profileFailed'].includes(contact.sharing) && p.persona ? (
        <Rise>
          <Touch
            disabled={busy}
            label={t(contact.sharing)}
            onPress={reviewProfile}
            style={{ ...row, paddingHorizontal: 18, paddingVertical: 6, backgroundColor: c.surface }}
          >
            <Avatar index={p.persona.avatar} size={34} />
            <T size={14} style={{ flex: 1 }} color={c.accent}>
              {t(contact.sharing)}
            </T>
            <Icon name="go" color={c.accent} size={17} />
          </Touch>
        </Rise>
      ) : null}
      <FlatList
        key={search === undefined ? 'chat' : 'search'}
        ref={list}
        data={history}
        inverted
        keyExtractor={keyOf}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        maintainVisibleContentPosition={{ minIndexForVisible: 0, autoscrollToTopThreshold: 64 }}
        contentContainerStyle={{ paddingHorizontal: 18, paddingVertical: 12 }}
        onScroll={(event) => {
          const far = event.nativeEvent.contentOffset.y > 90
          scrolling(far)
          if (!far) notify(false)
        }}
        scrollEventThrottle={100}
        renderItem={({ item, index }) => (
          <Bubble
            item={item}
            inspect={(entry) => {
              if (!busy) {
                Keyboard.dismiss()
                inspectRevision(entry)
                revise(entry.text)
              }
            }}
            account={p.account}
            t={t}
            sending={sending}
            animate={index === 0 && arriving === item.hash}
          />
        )}
        ListFooterComponent={
          search !== undefined ? (
            <T color={c.muted}>{history.length ? String(history.length) : t('noMatches')}</T>
          ) : (
            <View style={{ gap: 12, alignItems: 'center', paddingVertical: 14 }}>
              <View style={{ ...row, gap: 6 }}>
                <Icon name="lock" color={c.muted} size={15} />
                <T color={c.muted} size={13}>
                  {t('direct')}
                </T>
              </View>
              {readOlder && (
                <Button
                  alt
                  label={t('older')}
                  icon="recover"
                  disabled={busy}
                  onPress={() => run(refresh('older'), 'readFailure')}
                />
              )}
              {coverage?.gap && hint('gap')}
              {!history.length && (
                <>
                  <T w={2} size={18} style={{ textAlign: 'center' }}>
                    {t('emptyChat')}
                  </T>
                  {hint('inviteHelp')}
                  {requestButton}
                  {faucet}
                </>
              )}
            </View>
          )
        }
      />
      {search === undefined && away && unseen && (
        <Touch
          label={t('newMessages')}
          onPress={goLatest}
          style={{ alignSelf: 'center', backgroundColor: c.surface, paddingHorizontal: 20, borderRadius: 26 }}
        >
          <T color={c.accent} w={2}>
            {t('newMessages')}
          </T>
        </Touch>
      )}
      <View
        style={{
          paddingHorizontal: 16,
          paddingVertical: 10,
          gap: 6,
          borderTopWidth: 1,
          borderColor: c.surface,
        }}
      >
        {(!!error || (sending && !pending) || (busy && !sending)) && (
          <T size={13} color={c.accent}>
            {t(error ?? (sending ? 'encrypting' : 'wait'))}
          </T>
        )}
        {p.vaultJob && hint('vaultPending')}
        {search !== undefined ? null : blocked ? (
          <T color={c.muted}>{t('contactBlocked')}</T>
        ) : pending ? (
          <>
            {pending.to !== address && (
              <T>
                {t('pending')} · {short(pending.to)}
              </T>
            )}
            <Button
              alt
              disabled={busy}
              label={t('retrySame')}
              onPress={() => confirm('retrySame', 'warn', refresh('latest', true), pending.to)}
            />
          </>
        ) : (
          <>
            {trouble?.text && !text && (
              <Touch label={t('retryText')} onPress={() => compose(trouble.text!)}>
                <T color={c.accent}>{t('retryText')}</T>
              </Touch>
            )}
            <View style={{ ...row, alignItems: 'flex-end', gap: 10 }}>
              <TextInput
                multiline
                onFocus={() => focus(true)}
                onBlur={() => focus(false)}
                value={text}
                editable={!busy}
                placeholder={t('body')}
                accessibilityLabel={t('body')}
                onChangeText={compose}
                maxLength={maxBytes}
                autoCapitalize="sentences"
                autoCorrect={false}
                spellCheck={false}
                autoComplete="off"
                importantForAutofill="noExcludeDescendants"
                placeholderTextColor={c.muted}
                selectionColor={c.accent}
                style={{
                  flex: 1,
                  fontSize: 16,
                  fontFamily: font[0],
                  color: c.text,
                  backgroundColor: c.surface,
                  borderRadius: 23,
                  minHeight: 48,
                  maxHeight: 112,
                  paddingHorizontal: 16,
                  paddingVertical: 13,
                }}
              />
              <Touch
                label={t('publish')}
                disabled={!canSend}
                onPress={publish}
                style={{ borderRadius: 24, backgroundColor: c.accent }}
              >
                <Icon name="arrowUp" color={c.onAccent} size={24} />
              </Touch>
            </View>
            <View style={{ ...row, justifyContent: 'space-between', paddingHorizontal: 6 }}>
              <T color={c.muted} size={12}>
                Testnet · 1 + ≤100 drops
              </T>
              <T size={12} w={size > maxBytes ? 2 : 0} color={size > maxBytes ? c.text : c.muted}>
                {size} / {maxBytes} B
              </T>
            </View>
          </>
        )}
      </View>
    </View>
  )
}
