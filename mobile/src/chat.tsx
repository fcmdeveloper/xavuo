import React, { useContext, useState, useMemo } from 'react'
import { Alert, NativeModules, PermissionsAndroid, Platform, View } from 'react-native'
import Svg, { Path } from 'react-native-svg'
import qrcode from 'qrcode-generator'
import { utf8 } from '@scure/base'
import type { Profile, Peer } from './core'
import type { Tr } from './workspace'
import { Colors, Rise, Icon, Touch } from './motion'
import { Button, Input, T, row, spread } from './ui'
import { entropy } from './device'
import { activate, maxBytes, mine, pair, parseCode, publicCode } from './envelope'
import { fund, funded, send, sync, type Active, type Save } from './transport'
import type { Key } from './i18n'

type Task = (active: Active, save: Save) => Promise<void>
type Props = { p: Profile; t: Tr; busy: boolean; run: (task: Task, error: Key) => void }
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

export function Chat({ p, t, busy, run }: Props) {
  const c = useContext(Colors)
  const [mnemonic, seed] = useState(''),
    [passphrase, pass] = useState('')
  const [code, write] = useState(''),
    [text, compose] = useState('')
  const [status, say] = useState<Key>(),
    [candidate, review] = useState<Peer>()
  const [selected, select] = useState(''),
    [linking, show] = useState(false)
  const link = linking || !p.peers?.length
  const peers = p.peers ?? [],
    peer = peers.find((x) => x.pin === selected) ?? peers[0]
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
  const heading = (
    <View style={row}>
      <Icon name="shield" color={c.accent} size={28} />
      <T size={24} w={2} style={{ flexShrink: 1 }}>
        {t('direct')}
      </T>
    </View>
  )
  function confirm(action: Key, detail: Key, task: Task, address: string) {
    Alert.alert(t(action), t(detail) + '\n\n' + address, [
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
  if (!p.keys)
    return (
      <>
        {heading}
        {hint('old')}
        {hint('local')}
        <Input
          multiline
          value={mnemonic}
          onChangeText={seed}
          placeholder={t('seed')}
          accessibilityLabel={t('seed')}
          maxLength={512}
        />
        <Input
          multiline
          value={passphrase}
          onChangeText={pass}
          placeholder={t('pass')}
          accessibilityLabel={t('pass')}
          maxLength={512}
        />
        <Button
          label={t('enable')}
          disabled={busy || !mnemonic || !passphrase}
          onPress={() =>
            run(async (_, save) => {
              await save(await activate(p, { mnemonic, passphrase }))
              seed('')
              pass('')
            }, 'invalid')
          }
        />
      </>
    )
  const self = publicCode(mine(p))
  const history = (p.letters ?? [])
    .filter((x) => x.from === peer?.card.account || x.to === peer?.card.account)
    .slice(-40)
  const refresh = async (active: Active, save: Save, profile = p, retry = false) => {
    const result = await sync(profile, active, retry)
    await save(result.profile)
    if (active()) say(result.more && result.outcome === 'synced' ? 'partial' : result.outcome)
  }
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
  return (
    <>
      {heading}
      {!!peers.length && (
        <View style={row}>
          <Touch
            label={t(link ? 'back' : 'myCode')}
            disabled={busy || !!text}
            onPress={() => {
              show(!link)
              review(undefined)
              say(undefined)
            }}
            style={{ ...row, paddingHorizontal: 14, borderRadius: 22, backgroundColor: c.surface }}
          >
            <Icon name={link ? 'back' : 'plus'} color={c.accent} />
            <T size={14} w={1}>
              {t(link ? 'back' : 'myCode')}
            </T>
          </Touch>
        </View>
      )}
      {link ? (
        <>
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
                  run(async (active, save) => {
                    await save(pair(p, candidate))
                    if (active()) {
                      select(candidate.pin)
                      show(false)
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
        </>
      ) : (
        peer && (
          <>
            {peers.map((x) => (
              <Touch
                key={x.pin}
                label={x.card.account}
                disabled={busy || !!text}
                onPress={() => select(x.pin)}
                style={{ ...row, padding: 14, borderRadius: 14, backgroundColor: c.surface }}
              >
                <Icon name="contacts" color={x === peer ? c.accent : c.muted} />
                <View style={{ flex: 1 }}>
                  <T w={2}>{short(x.card.account)}</T>
                  <T size={12} color={c.muted}>
                    {short(x.pin)}
                  </T>
                </View>
                {x === peer && <Icon name="check" color={c.accent} />}
              </Touch>
            ))}
            <Button
              label={t('sync')}
              icon="recover"
              alt
              disabled={busy}
              onPress={() => run((a, s) => refresh(a, s), 'netError')}
            />
            {!!history.length && (
              <T w={1} size={14} color={c.muted}>
                {t('recent')}
              </T>
            )}
            {history.map((x) => {
              const own = x.from === p.account
              const fg = own ? c.onAccent : c.text
              return (
                <Rise
                  key={x.hash}
                  style={{
                    ...panel,
                    alignSelf: own ? 'flex-end' : 'flex-start',
                    maxWidth: '91%',
                    gap: 6,
                    borderBottomRightRadius: own ? 3 : 18,
                    borderBottomLeftRadius: own ? 18 : 3,
                    backgroundColor: own ? c.accent : c.surface,
                  }}
                >
                  <T color={fg} select>
                    {x.text}
                  </T>
                  <View style={{ ...row, gap: 5 }}>
                    <Icon name="check" size={14} color={fg} />
                    <T size={11} color={fg}>
                      {t(own ? 'me' : 'peer')} · {t('valid')} #{x.ledger}
                    </T>
                  </View>
                </Rise>
              )
            })}
            {p.pending ? (
              <View style={panel}>
                <T color={c.accent}>
                  {t('pending')} · {short(p.pending.to)}
                </T>
                <T size={12} select>
                  {p.pending.hash}
                </T>
                <Button
                  alt
                  disabled={busy}
                  label={t('retrySame')}
                  onPress={() =>
                    confirm('retrySame', 'warn', (a, s) => refresh(a, s, p, true), p.pending!.to)
                  }
                />
              </View>
            ) : (
              <>
                <Input
                  multiline
                  value={text}
                  editable={!busy}
                  placeholder={t('body')}
                  accessibilityLabel={t('body')}
                  onChangeText={compose}
                  maxLength={maxBytes}
                />
                <View style={spread}>
                  <T size={13} color={c.muted}>
                    XRPL Testnet
                  </T>
                  <T size={13} color={size > maxBytes ? c.text : c.muted}>
                    {size} / {maxBytes} B
                  </T>
                </View>
                <Button
                  label={t('publish')}
                  icon="go"
                  disabled={busy || size > maxBytes || !text.trim()}
                  onPress={() =>
                    confirm(
                      'publish',
                      'warn',
                      async (active, save) => {
                        const queued = await send(p, peer, text, entropy, active, async (next) => {
                          await save(next)
                          if (active()) compose('')
                        })
                        if (!active()) return
                        await new Promise<void>((resolve) => setTimeout(resolve, 4200))
                        if (active()) await refresh(active, save, queued)
                      },
                      peer.card.account
                    )
                  }
                />
              </>
            )}
          </>
        )
      )}
      {!!status && !busy && (
        <T w={1} color={c.accent}>
          {t(status)}
        </T>
      )}
      {!candidate && (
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
      )}
    </>
  )
}
