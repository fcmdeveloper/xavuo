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
import type { Profile, Peer, Words } from './core'
import type { Tr } from './workspace'
import { Colors, Rise, Icon, Touch, Reduced, font } from './motion'
import { Button, Input, T, row, spread } from './ui'
import { entropy } from './device'
import { activate, maxBytes, mine, pair, parseCode, publicCode } from './envelope'
import { fund, funded, send, sync, type Active, type Save } from './transport'
import type { Key } from './i18n'

import { BackupFields, readyWords } from './backup'
import { Bubble, Pulse, type Entry } from './bubble'
import { reconstruct, Mismatch } from './recovery'
import type { InboxState } from './watch'

type Task = (active: Active, save: Save, current: Profile) => Promise<void>
type Props = {
  p: Profile
  t: Tr
  busy: boolean
  inbox: InboxState
  error?: Key
  run: (task: Task, error: Key) => void
}
const short = (s: string) => s.slice(0, 7) + '…' + s.slice(-6)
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
export function Chat({ p, t, busy, run, inbox, error }: Props) {
  const c = useContext(Colors),
    reduce = useContext(Reduced)
  const [words, change] = useState<Words>(blank)
  const [page, setPage] = useState<'chat' | 'link' | 'details' | 'restore'>('chat')
  const [code, write] = useState(''),
    [text, compose] = useState(''),
    [selected, select] = useState('')
  const [candidate, review] = useState<Peer>(),
    [status, say] = useState<Key>()
  const [progress, setProgress] = useState<number>(),
    [report, setReport] = useState<{ found: number; missing: number; reached: boolean }>()
  const [sending, dispatch] = useState(false)
  const peers = p.peers ?? [],
    peer = peers.find((x) => x.pin === selected) ?? peers[0]
  const address = peer?.card.account
  const list = useRef<FlatList<Entry>>(null)
  const [away, scrolling] = useState(false)
  const history = useMemo(() => {
    const entries: Entry[] = contactMessages(p, address).reverse()
    if (p.trouble && p.trouble.to === address) entries.unshift(p.trouble)
    if (p.pending && p.pending.to === address) entries.unshift(p.pending)
    return entries
  }, [p.letters, p.pending, p.trouble, address])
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
    Alert.alert(t(action), t(detail) + '\n\n' + destination, [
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
      pair(p, contact)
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
        {peer && back}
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
              label={t('match')}
              disabled={busy}
              icon="check"
              onPress={() =>
                run(async (active, save, current) => {
                  await save(pair(current, candidate))
                  if (active()) {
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
            <T w={2}>{t('myCode')}</T>
            <QR code={self} />
            <T color={c.accent} size={14} w={1} style={{ textAlign: 'center' }}>
              {p.pin.match(/.{4}/g)?.join(' ')}
            </T>
            {hint('linkHelp')}
            <Button label={t('scan')} disabled={busy} onPress={() => inspect(true)} icon="contacts" />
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
  const coverage = p.coverage
  const readOlder = coverage && !coverage.origin && !coverage.gap
  if (page === 'details')
    return (
      <ScrollView key="details" contentContainerStyle={sheet}>
        {back}
        {label('details')}
        {peers.map((x) => (
          <Touch
            key={x.pin}
            label={x.card.account}
            selected={peer === x}
            disabled={busy || (!!text && peer !== x)}
            style={{ ...row, ...panel }}
            onPress={() => {
              select(x.pin)
              setPage('chat')
              say(undefined)
              scrolling(false)
              notify(false)
            }}
          >
            <Icon name={peer === x ? 'check' : 'contacts'} color={c.accent} />
            <View style={{ flex: 1, gap: 6 }}>
              <T w={1} size={14}>
                {x.card.account}
              </T>
              <T size={12} color={c.muted}>
                {x.pin.match(/.{4}/g)?.join(' ')}
              </T>
            </View>
          </Touch>
        ))}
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
  const canSend = !busy && !pending && !!text.trim() && size <= maxBytes
  function publish() {
    if (!canSend) return
    confirm(
      'publish',
      'warn',
      async (active, save, current) => {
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
      },
      address
    )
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
              setPage('details')
            }}
            style={{ ...row, justifyContent: 'flex-start' }}
          >
            <View style={{ padding: 11, backgroundColor: c.surface, borderRadius: 24 }}>
              <Icon name="contacts" color={c.accent} />
            </View>
            <View style={{ flex: 1, gap: 3 }}>
              <T size={16} w={2} limit={1}>
                {short(address)}
              </T>
              <View style={{ ...row, gap: 4 }}>
                <Pulse active={live} />
                <T size={12} limit={1} color={live ? c.accent : c.muted} style={{ flexShrink: 1 }}>
                  Testnet · {t(inbox)}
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
            setPage('details')
          }}
        >
          <Icon name="more" />
        </Touch>
      </View>
      <FlatList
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
            account={p.account}
            t={t}
            sending={sending}
            animate={index === 0 && arriving === item.hash}
          />
        )}
        ListFooterComponent={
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
                {hint('syncHelp')}
                {faucet}
              </>
            )}
          </View>
        }
      />
      {away && unseen && (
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
        {pending ? (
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
                XRPL Testnet · 1 drop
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
