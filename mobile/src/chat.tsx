import { walletLabel } from './realms'
import { useContacts } from './PublicPanel'
import { quickSendHint, useDeliveryCost } from './useDeliveryCost'
import { readsEnabled, readsLeft } from './receipts'
import { useMessageMenu } from './messageMenu'
import { hideKey } from './social'
import { unreadCounts } from './unread'
import { LatestButton, ChatCanvas } from './chatStyle'
import { useDelayed } from './useDelayed'
import { DialogContext, toneColor } from './dialog'
import { InvoiceScreen, useInvoiceClock } from './InvoiceScreen'
import { isBill, isDirect, invoiceState } from './invoices'
import type { Verify } from './Authorization'
import { Composer } from './composer'
import React, { useContext, useState, useMemo, useRef, useEffect } from 'react'
import {
  NativeModules,
  PermissionsAndroid,
  Platform,
  View,
  FlatList,
  ScrollView,
  Keyboard,
} from 'react-native'
import { utf8 } from '@scure/base'
import type { Profile, Peer, Words, SocialEvent } from './core'
import { Avatar } from './avatar'
import type { Destination } from './inbox'
import {
  setAlias,
  avatars as avatarNames,
  link,
  short,
  conversations,
  inspectContact,
  setHidden,
  toggleBlock,
  searchHistory,
  timeline,
  canEdit,
  type ThreadEntry,
} from './social'
import type { Tr } from './workspace'
import { Colors, Rise, Icon, Touch, Reduced } from './motion'
import { Button, Input, T, row, spread } from './ui'
import { entropy } from './device'
import { activate, maxBytes } from './envelope'
import { send, sync, type Active, type Save } from './transport'
import type { Key } from './i18n'

import { BackupFields, readyWords } from './backup'
import { useTimeline } from './useTimeline'
import { useOutbox, OutboxLane, OutboxContext } from './OutboxLane'
import { directText } from './outbox'
import { chunks, maxLong } from './fragment'
import { instantPermit, usedToday } from './instant'
import { randomId } from './vault'
import { sendQueued } from './transport'
import { cost, xrp } from './cost'
import { Bubble, Pulse, type Entry } from './bubble'
import { reconstruct, Mismatch } from './recovery'
import type { InboxState } from './watch'

type Task = (active: Active, save: Save, current: Profile) => Promise<void>
type Props = {
  bio: boolean
  verify: Verify
  backRef: React.RefObject<(() => boolean) | undefined>
  onHidden: () => void
  exit: () => void
  pull?: React.ReactElement
  destination: Destination
  p: Profile
  t: Tr
  busy: boolean
  visible: (address?: string) => void
  onSeen: (hashes: string[]) => void
  inbox: InboxState
  error?: Key
  run: (task: Task, error: Key) => Promise<void>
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
export function Chat({
  verify,
  bio,
  onHidden,
  backRef,
  exit,
  pull,
  visible,
  onSeen,
  p,
  t,
  busy,
  run,
  inbox,
  error,
  destination,
}: Props) {
  const showDialog = useContext(DialogContext)
  const price = useDeliveryCost(t)
  const c = useContext(Colors),
    reduce = useContext(Reduced)
  const delayed = useDelayed(p.pending?.hash)
  const [words, change] = useState<Words>(blank)
  const [billRef, setBillRef] = useState<string>()
  const [page, setPage] = useState<'invoice' | 'chat' | 'link' | 'details' | 'restore' | 'review'>(
    destination.editAlias
      ? 'details'
      : destination.reviewProfile
        ? 'review'
        : destination.pin
          ? 'chat'
          : 'link'
  )
  const [code, write] = useState(''),
    [text, compose] = useState(''),
    [selected, select] = useState(destination.pin ?? '')
  const [candidate, review] = useState<Peer>(),
    [status, say] = useState<Key>()
  const [progress, setProgress] = useState<number>(),
    [report, setReport] = useState<{ found: number; missing: number; reached: boolean }>()
  const [sending, dispatch] = useState(false)
  const box = useOutbox(p)
  const pressed = useRef(false)
  useEffect(() => {
    pressed.current = false
  }, [text])
  const peers = p.peers ?? [],
    peer = peers.find((x) => x.pin === selected) ?? peers[0]
  const address = peer?.card.account
  const [expected, expect] = useState(destination.expected)
  const contact = useContacts(p, address ?? '').find((x) => x.address === address)
  const [alias, rename] = useState<string | undefined>(() =>
    destination.editAlias ? (contact?.alias ?? '') : undefined
  )
  function closeAlias() {
    rename(undefined)
    if (destination.editAlias) onHidden()
  }
  function saveAlias(value: string) {
    Keyboard.dismiss()
    void run(async (active, save, current) => {
      await save(setAlias(current, address, value))
      if (active()) closeAlias()
    }, 'invalid')
  }
  const [search, find] = useState<string>()
  const [typing, focus] = useState(false)
  const [revision, inspectRevision] = useState<ThreadEntry>()
  const history = useMemo(() => {
    const saved = timeline(contactMessages(p, address)).filter(
      (l) =>
        !(
          l.event?.kind === 'fragment' &&
          l.from === p.account &&
          p.outbox?.some((m) => m.kind === 'direct' && m.to === address && m.batch === l.parts?.batch)
        )
    )
    if (search !== undefined)
      return searchHistory(
        saved.filter((x) => !p.hiddenMessages?.includes(hideKey(x))),
        search
      )
    const entries: Entry[] = saved
    if (
      p.trouble &&
      p.trouble.event?.kind !== 'space' &&
      p.trouble.event?.kind !== 'read' &&
      p.trouble.event?.kind !== 'fragment' &&
      p.trouble.to === address
    )
      entries.push(p.trouble)
    if (
      p.pending &&
      p.pending.event?.kind !== 'space' &&
      p.pending.event?.kind !== 'read' &&
      p.pending.event?.kind !== 'fragment' &&
      p.pending.to === address
    )
      entries.push(p.pending)
    return entries
  }, [p.letters, p.hiddenMessages, p.pending, p.trouble, p.outbox, address, search])
  const {
    props: stream,
    items,
    ready: opened,
    older: earlier,
    more,
    away,
    end,
  } = useTimeline<Entry>(
    [address, page, search === undefined, !!revision].join('/'),
    history,
    search !== undefined
  )
  const clock = useInvoiceClock(page === 'chat' && items.some((l) => l.event?.kind === 'invoice'))
  const count = useMemo(() => (away && address ? (unreadCounts(p).get(address) ?? 0) : 0), [p, address, away])
  const [replacement, revise] = useState('')
  useEffect(() => {
    if (page === 'chat' && address && !away && search === undefined && !revision) {
      visible(address)
      return () => visible()
    }
  }, [page, address, away, search, revision, visible])
  const { enabled } = useContext(OutboxContext)
  const viewability = useRef({ viewAreaCoveragePercentThreshold: 65 }).current
  const [inView, setInView] = useState<string[]>([])
  const observe = useRef(({ viewableItems }: { viewableItems: { item: Entry }[] }) => {
    setInView(viewableItems.flatMap(({ item }) => ('ledger' in item && !item.event ? [item.hash] : [])))
  }).current
  // Exclude the hidden initial scroll, search, overlays and other screens.
  const shown =
    enabled &&
    opened &&
    page === 'chat' &&
    search === undefined &&
    !revision &&
    readsEnabled(p) &&
    (!p.mainnet || readsLeft(p) > 0) &&
    p.readCandidates?.length
      ? inView
          .filter(
            (hash) =>
              p.readCandidates?.includes(hash) &&
              items.some((x) => x.hash === hash && 'ledger' in x && x.from === address && !x.event)
          )
          .join(',')
      : ''
  useEffect(() => {
    if (!shown) return
    const timer = setTimeout(() => onSeen(shown.split(',')), 650)
    return () => clearTimeout(timer)
  }, [shown, onSeen])
  const menu = useMessageMenu(p, t, busy, run)
  const keyOf = (x: Entry) => x.hash
  const last = history.at(-1)?.hash
  const before = useRef(last)
  const arriving = last !== before.current ? last : undefined
  useEffect(() => {
    before.current = last
  }, [last])
  const partCount = useMemo(() => {
    try {
      return chunks(text).length
    } catch {
      return 0
    }
  }, [text])
  const size = useMemo(() => {
    try {
      return utf8.decode(text).length
    } catch {
      return maxLong + 1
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
  function previousPage() {
    if (alias !== undefined) {
      closeAlias()
      return
    }
    setPage('chat')
    setBillRef(undefined)
    inspectRevision(undefined)
    revise('')
    change(blank)
    say(undefined)
    review(undefined)
    write('')
    setReport(undefined)
    setProgress(undefined)
  }
  useEffect(() => {
    backRef.current = () => {
      if (!peer || (page === 'link' && !selected)) return false
      if (page !== 'chat' || revision) {
        previousPage()
        return true
      }
      if (search !== undefined) {
        find(undefined)
        return true
      }
      return false
    }
    return () => {
      backRef.current = undefined
    }
  })
  const back = (
    <Touch
      disabled={busy}
      label={t('back')}
      onPress={previousPage}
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
    showDialog(
      t(action),
      notice + t(detail) + '\n\n' + destination + (action === 'retrySame' ? '' : '\n\n' + price(1)),
      [
        { text: t('cancel'), style: 'cancel' },
        {
          text: t(action),
          onPress: () => {
            say(undefined)
            void run(task, 'netError')
          },
        },
      ],
      'warning'
    )
  }
  function inspect(useCamera: boolean) {
    review(undefined)
    run(async (active, _, current) => {
      const value = useCamera ? await scan() : code
      if (!active() || !value) return
      const result = inspectContact(current, value, expected)
      if (result.kind === 'newQr') return review(result.peer)
      if (result.kind !== 'existingQr' && result.kind !== 'changedQr') {
        showDialog(t(result.kind), undefined, [], result.kind === 'ownQr' ? 'info' : 'warning')
        return
      }
      const x = result.existing
      const details = x.name + '\n' + x.address
      if (result.kind === 'changedQr') {
        showDialog(t('changedQr'), details + '\n\n' + t('changedQrHelp'), [], 'danger')
        return
      }
      const openSaved = () => {
        if (!active()) return
        expect(undefined)
        select(x.peer.pin)
        previousPage()
        compose('')
      }
      showDialog(
        t(x.hidden ? 'hiddenPeer' : 'existingQr'),
        details + (x.sharing === 'contactBlocked' ? '\n\n' + t('contactBlocked') : ''),
        [
          { text: t('cancel'), style: 'cancel' },
          {
            text: t(x.hidden ? 'unhideContact' : 'openSaved'),
            onPress: () => {
              if (!x.hidden) return openSaved()
              run(async (live, save, latest) => {
                if (!latest.peers?.some((v) => v.pin === x.peer.pin)) throw Error()
                await save(setHidden(latest, x.address, false))
                if (live()) openSaved()
              }, 'storage')
            },
          },
        ],
        'info'
      )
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
  const close = (
    <Touch label={t('back')} onPress={exit} disabled={busy} style={{ alignSelf: 'flex-start' }}>
      <Icon name="back" />
    </Touch>
  )
  if (!p.keys)
    return (
      <ScrollView contentContainerStyle={sheet} keyboardShouldPersistTaps="handled">
        {close}
        {label('enable')}
        {hint(p.recovery === 'funds' ? 'fundsActive' : 'old')}
        <BackupFields busy={busy} words={words} change={change} t={t} />
        <Button
          label={t('enable')}
          disabled={busy || !readyWords(words)}
          onPress={() =>
            run(async (active, save, current) => {
              const full = await activate(current, words)
              if (!active()) return
              if (current.recovery === 'funds') {
                showDialog(t('fingerprint'), full.pin + '\n\n' + t('chatMatch'), [
                  { text: t('cancel'), style: 'cancel' },
                  {
                    text: t('enable'),
                    onPress: () => {
                      if (active())
                        void run(async (_, commit, latest) => {
                          if (
                            latest.account !== full.account ||
                            latest.recovery !== 'funds' ||
                            latest.fundsKey !== full.keys?.transport ||
                            latest.mainnet !== full.mainnet
                          )
                            throw Error()
                          await commit({
                            ...latest,
                            recovery: 'split',
                            keys: full.keys,
                            pin: full.pin,
                            fundsKey: undefined,
                          })
                          change(blank)
                        }, 'invalid')
                    },
                  },
                ])
                return
              }
              await save(full)
              change(blank)
            }, 'invalid')
          }
        />
        {feedback}
      </ScrollView>
    )
  if (!peer || page === 'link') {
    return (
      <ScrollView key="link" contentContainerStyle={sheet} keyboardShouldPersistTaps="handled">
        {peer && !!selected ? back : close}
        {expected && (
          <View style={panel}>
            {hint('quarantine')}
            <T select>{expected}</T>
          </View>
        )}
        {candidate ? (
          <Rise style={panel}>
            {label('newQr')}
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
            {label('newChat')}
            {hint('linkHelp')}
            <Button label={t('scan')} disabled={busy} onPress={() => inspect(true)} icon="qr" />
            <View style={panel}>
              <T w={1}>{t('manual')}</T>
              <Input
                placeholder={t('pasteContactCode')}
                accessibilityLabel={t('manual')}
                value={code}
                maxLength={151}
                onChangeText={write}
              />
              <Button label={t('next')} alt disabled={busy || !code} onPress={() => inspect(false)} />
            </View>
          </>
        )}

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
            <BackupFields busy={busy} words={words} t={t} change={change} />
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
                    const check = await reconstruct(
                      words,
                      current.pin,
                      peer,
                      active,
                      (n) => {
                        if (active()) setProgress(n)
                      },
                      undefined,
                      current.recovery === 'split' ? 'split' : 'legacy'
                    )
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
  const avatar = contact?.avatar ?? { index: parseInt(peer.pin.slice(0, 2), 16) % 6 }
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
        ? event.value.name +
          ' · ' +
          (event.value.nft
            ? (event.value.nft.startsWith('w') ? t('externalNFT') : 'NFT') + ' · ' + event.value.nft.slice(-8)
            : t(avatarNames[event.value.avatar % 10])) +
          '\n' +
          event.value.bio +
          '\n\n'
        : '') + address
    )
  }
  const blocked = contact?.sharing === 'contactBlocked'
  function showBill(ref?: string) {
    if (p.mainnet || busy) return
    Keyboard.dismiss()
    focus(false)
    say(undefined)
    setBillRef(ref)
    setPage('invoice')
  }
  if (page === 'invoice' && !p.mainnet) {
    const source = billRef
      ? p.letters?.find((l) => l.hash === billRef && (l.from === address || l.to === address))
      : undefined
    if (billRef && (!source || (!isBill(source) && !isDirect(source))))
      return (
        <View style={sheet}>
          {back}
          {hint('billUnknown')}
        </View>
      )
    return (
      <InvoiceScreen
        t={t}
        p={p}
        peer={peer}
        x={source && isBill(source) ? source : undefined}
        payment={source && isDirect(source) ? source : undefined}
        busy={busy}
        bio={bio}
        verify={verify}
        exit={previousPage}
        price={price(1)}
        run={run}
      />
    )
  }
  const canShare =
    !!p.persona &&
    !busy &&
    !p.pending &&
    !p.vaultJob &&
    !p.trustJob &&
    !blocked &&
    contact?.sharing !== 'profileCurrent'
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
            <Avatar nft={p.persona.nft} account={p.account} index={p.persona.avatar} size={62} />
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
                <Avatar
                  account={p.account}
                  nft={contact.published.nft}
                  index={contact.published.avatar}
                  size={38}
                />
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
          <View style={row}>
            <Icon name="lock" size={18} color={c.accent} />
            <T size={14} w={2} style={{ flex: 1 }} color={c.accent}>
              {t('contactPrivacy')}
            </T>
          </View>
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
              disabled={
                busy || !!p.pending || !!p.trustJob || !!p.vaultJob || !fits || replacement === revision.text
              }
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
      disabled={busy || !!p.pending || !!p.trustJob || !!p.vaultJob || blocked}
      onPress={() => share({ kind: 'request' })}
    />
  )
  const coverage = p.coverage
  const readOlder = coverage && !coverage.origin && !coverage.gap
  if (page === 'details')
    return (
      <ScrollView key="details" keyboardShouldPersistTaps="handled" contentContainerStyle={sheet}>
        {back}
        {label('details')}
        {!p.mainnet && !blocked && (
          <Button alt label={t('chatPayments')} icon="invoice" disabled={busy} onPress={() => showBill()} />
        )}
        <Rise style={panel}>
          <View style={row}>
            <Avatar {...avatar} size={62} />
            <View style={{ flex: 1, gap: 4 }}>
              <T w={2} size={18}>
                {contact?.name ?? short(address)}
              </T>
            </View>
          </View>
          {contact?.alias && contact.sharedName && contact.sharedName !== contact.alias && (
            <T color={c.muted}>{contact.sharedName}</T>
          )}
          {!!contact?.about && <T>{contact.about}</T>}
          {alias === undefined ? (
            <Touch
              label={t('chatAlias')}
              onPress={() => rename(contact?.alias ?? '')}
              disabled={busy}
              style={spread}
            >
              <T color={c.accent} w={1}>
                {t('chatAlias')}
              </T>
              <Icon name="go" color={c.accent} size={18} />
            </Touch>
          ) : (
            <View style={{ gap: 8 }}>
              <T w={2}>{t('chatAlias')}</T>
              <Input
                accessibilityLabel={t('chatAlias')}
                placeholder={contact?.sharedName || short(address)}
                value={alias}
                onChangeText={rename}
                maxLength={80}
                editable={!busy}
                autoFocus
              />
              {hint('aliasLocal')}
              <Button
                label={t('save')}
                disabled={busy || !alias.trim() || alias.trim() === contact?.alias}
                onPress={() => saveAlias(alias)}
              />
              <View style={spread}>
                <Touch label={t('cancel')} disabled={busy} onPress={closeAlias}>
                  <T color={c.muted}>{t('cancel')}</T>
                </Touch>
                {!!contact?.alias && (
                  <Touch label={t('aliasRemove')} disabled={busy} onPress={() => saveAlias('')}>
                    <T color={toneColor(c, 'danger')}>{t('aliasRemove')}</T>
                  </Touch>
                )}
              </View>
            </View>
          )}
          {hint('address')}
          <T size={14} select>
            {address}
          </T>
          {hint('fingerprint')}
          <T size={14} color={c.accent} select>
            {peer.pin.match(/.{4}/g)?.join(' ')}
          </T>
        </Rise>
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
          label={t('hideContact')}
          disabled={busy || p.pending?.to === address}
          onPress={() =>
            showDialog(
              t('hideContact'),
              (contact?.name ?? short(address)) + '\n\n' + t('hideHelp'),
              [
                { text: t('cancel'), style: 'cancel' },
                {
                  text: t('hideContact'),
                  onPress: () =>
                    run(async (active, save, current) => {
                      await save(setHidden(current, address, true))
                      if (active()) onHidden()
                    }, 'storage'),
                },
              ],
              'info'
            )
          }
        />
        <Button
          alt
          icon="lock"
          label={t(blocked ? 'unblock' : 'block')}
          disabled={busy || p.pending?.to === address}
          onPress={() =>
            showDialog(t(blocked ? 'unblock' : 'block'), t('blockHelp') + '\n\n' + address, [
              { text: t('cancel'), style: 'cancel' },
              {
                text: t(blocked ? 'unblock' : 'block'),
                style: blocked ? undefined : 'destructive',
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
        <View style={panel}>
          <T w={2}>XRPL {p.mainnet ? 'Mainnet' : 'Testnet'}</T>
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
              {!p.mainnet && delayed && p.pending.to === address && p.pending.event?.kind !== 'space' && (
                <Button
                  alt
                  disabled={busy}
                  label={t('retrySame')}
                  onPress={() => confirm('retrySame', 'warn', refresh('latest', true), p.pending!.to)}
                />
              )}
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
        {feedback}
      </ScrollView>
    )
  const goLatest = () => {
    end(!reduce)
  }
  const pending = p.pending
  const preparing = box.rows.some((x) => x.scope === address)
  const trouble = p.trouble?.to === address ? p.trouble : undefined
  const live = inbox === 'live' || inbox === 'catchingUp'
  const permit = instantPermit(p)
  const overBudget = permit && permit.limit !== null && usedToday(p) + partCount > permit.limit
  const canSend = box.available && !blocked && !!text.trim() && partCount > 0 && !overBudget
  function publish() {
    if (!canSend || pressed.current) return
    pressed.current = true
    const enqueue = async () => {
      try {
        const batch = partCount > 1 ? await randomId(entropy) : undefined
        say(undefined)
        box.push(directText(p, peer, text, batch))
        compose((current) => (current === text ? '' : current))
        goLatest()
      } catch {
        pressed.current = false
        say('invalid')
      }
    }
    if (p.mainnet ? permit || partCount === 1 : p.quickSend) return void enqueue()
    showDialog(
      t('publish'),
      [
        ...(partCount > 1 ? [t('partsProgress') + ' · ' + partCount, t('partsHelp')] : [text]),
        address,
        price(partCount),
        t('gPublic'),
        ...(p.mainnet ? [] : [quickSendHint(t)]),
      ].join('\n\n'),
      [
        { text: t('cancel'), style: 'cancel' },
        { text: t('publish'), onPress: enqueue },
      ],
      'warning',
      () => {
        pressed.current = false
      }
    )
  }
  return (
    <View style={{ flex: 1 }}>
      <View
        style={{
          ...row,
          paddingHorizontal: 8,
          paddingVertical: 6,
          borderBottomWidth: 1,
          borderColor: c.surface,
          gap: 8,
        }}
      >
        {close}
        <View style={{ flex: 1, minWidth: 0 }}>
          <Touch
            label={(contact?.name ?? short(address)) + ' · ' + t('details')}
            disabled={busy}
            onPress={() => {
              say(undefined)
              focus(false)
              setPage('details')
            }}
            style={{ ...row, width: '100%', justifyContent: 'flex-start' }}
          >
            <Rise key={avatar.index}>
              <Avatar {...avatar} size={46} />
            </Rise>
            <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
              <T size={17} w={2} limit={1}>
                {contact?.name ?? short(address)}
              </T>
              <View style={{ ...row, gap: 4 }}>
                <T size={12} limit={1} color={c.muted} style={{ flexShrink: 1 }}>
                  {contact?.name !== short(address) ? '…' + address.slice(-5) + ' · ' : ''}
                  {p.mainnet ? 'Mainnet' : 'Testnet'}
                </T>
              </View>
              <View style={{ ...row, gap: 4 }}>
                <T size={12} w={2} color={c.accent} limit={1} style={{ flexShrink: 1, maxWidth: '55%' }}>
                  {walletLabel(p)}
                </T>
                <Pulse active={live} />
                <T size={12} color={live ? c.accent : c.muted} limit={1} style={{ flexShrink: 1 }}>
                  {t(inbox)}
                </T>
              </View>
            </View>
          </Touch>
        </View>
        {!p.mainnet && !blocked && (
          <Touch label={t('chatPayments')} disabled={busy} onPress={() => showBill()}>
            <Icon name="invoice" color={c.accent} size={24} />
          </Touch>
        )}
        <Touch
          label={t('details')}
          disabled={busy}
          onPress={() => {
            say(undefined)
            focus(false)
            setPage('details')
          }}
        >
          <Icon name="menu" />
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
              end()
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
            <Avatar nft={p.persona.nft} account={p.account} index={p.persona.avatar} size={34} />
            <T size={14} style={{ flex: 1 }} color={c.accent}>
              {t(contact.sharing)}
            </T>
            <Icon name="go" color={c.accent} size={17} />
          </Touch>
        </Rise>
      ) : null}
      <ChatCanvas>
        <FlatList
          key={address + (search === undefined ? 'chat' : 'search')}
          {...stream}
          data={items}
          viewabilityConfig={viewability}
          onViewableItemsChanged={observe}
          style={{ flex: 1, opacity: opened ? 1 : 0 }}
          keyExtractor={keyOf}
          ListFooterComponent={
            search === undefined ? (
              <OutboxLane
                p={p}
                scope={address}
                t={t}
                box={box}
                busy={busy}
                run={run}
                failure="netError"
                deliver={async (item, active, save, current) => {
                  dispatch(true)
                  try {
                    await sendQueued(current, item, entropy, active, save)
                  } finally {
                    if (active()) dispatch(false)
                  }
                }}
              />
            ) : undefined
          }
          refreshControl={pull}
          renderItem={({ item, index }) => (
            <Bubble
              {...menu(item)}
              invoice={
                !p.mainnet && 'ledger' in item && isDirect(item)
                  ? { label: t('payValid'), action: t('billReceipt'), open: () => showBill(item.hash) }
                  : !p.mainnet && 'ledger' in item && isBill(item)
                    ? {
                        label: t(invoiceState(p, item, clock)),
                        action: t(p.settled?.[item.hash] ? 'billReceipt' : 'billDetails'),
                        open: () => showBill(item.hash),
                      }
                    : undefined
              }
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
              animate={!sending && opened && index === items.length - 1 && arriving === item.hash}
            />
          )}
          ListHeaderComponent={
            earlier ? (
              <Button alt label={t('older')} onPress={more} />
            ) : search !== undefined ? (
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
                {!history.length && !preparing && (
                  <>
                    <T w={2} size={18} style={{ textAlign: 'center' }}>
                      {t('emptyChat')}
                    </T>
                    {hint('inviteHelp')}
                    {requestButton}
                  </>
                )}
              </View>
            )
          }
        />
        {search === undefined && away && <LatestButton t={t} count={count} jump={goLatest} />}
      </ChatCanvas>
      <View
        style={{
          paddingHorizontal: 16,
          paddingVertical: 10,
          gap: 6,
          borderTopWidth: 1,
          borderColor: c.surface,
        }}
      >
        {(!!error || (!preparing && busy && !sending)) && (
          <T size={13} color={error ? toneColor(c, 'danger') : c.accent}>
            {t(error ?? 'wait')}
          </T>
        )}
        {p.trustJob && hint('linePending')}
        {p.vaultJob && hint('vaultPending')}
        {search !== undefined ? null : blocked ? (
          <T color={c.muted}>{t('contactBlocked')}</T>
        ) : (
          <>
            {pending &&
              pending.event?.kind !== 'read' &&
              (pending.to !== address || pending.event?.kind === 'space') && (
                <T color={c.muted} size={13}>
                  {t('pending')} · {short(pending.to)}
                </T>
              )}
            {trouble?.text && !text && (
              <Touch label={t('retryText')} onPress={() => compose(trouble.text!)}>
                <T color={c.accent}>{t('retryText')}</T>
              </Touch>
            )}
            {overBudget && hint('instantReached')}
            <Composer
              text={text}
              compose={compose}
              focus={(on) => {
                focus(on)
                if (on) goLatest()
              }}
              limit={maxLong}
              placeholder={t('body')}
              label={t('publish')}
              canSend={canSend}
              publish={publish}
            />
            <View style={{ ...row, flexWrap: 'wrap', justifyContent: 'center', paddingHorizontal: 6 }}>
              <View style={{ ...row, gap: 5, maxWidth: '100%' }}>
                <Icon name="lock" size={14} color={c.muted} />
                <T color={c.muted} size={12} style={{ flexShrink: 1, textAlign: 'center' }}>
                  {t('directPrivacy')}
                </T>
              </View>
              {size >= maxBytes * 0.8 && (
                <T size={12} w={partCount ? 0 : 2} color={partCount ? c.muted : c.text}>
                  {size} / {maxLong} B
                  {partCount > 1
                    ? ' · ' + partCount + ' × 1 drop · ' + t('feeCap') + ' ' + xrp(cost(partCount, '100'))
                    : ''}
                </T>
              )}
            </View>
          </>
        )}
      </View>
    </View>
  )
}
