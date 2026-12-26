import React, { useContext, useEffect, useState } from 'react'
import { View, Keyboard } from 'react-native'
import { Colors, Icon, Rise, Touch } from './motion'
import { T, row, Input, Button } from './ui'
import { DialogContext, toneColor } from './dialog'
import { BackupFields, readyWords } from './backup'
import { generate, identify, type Profile, type Words } from './core'
import { realm, walletId, wallets, privateMode, type Realm } from './realms'
import { entropy } from './device'
import type { Tr } from './workspace'
import type { Key } from './i18n'
import { Artwork, GnocchitoGallery } from './NFTChoice'
import { watchNFTs, addWatch, watchKey, watchAddress, type WatchAddress } from './nftWatch'
import { short } from './social'
type Props = { p: Profile; t: Tr; busy: boolean }
export function WatchPanel({ p, t, busy, save }: Props & { save: (list: WatchAddress[]) => void }) {
  const c = useContext(Colors),
    dialog = useContext(DialogContext)
  const [opened, open] = useState(false),
    [input, write] = useState(''),
    [address, pick] = useState<WatchAddress>()
  const [result, set] = useState<Awaited<ReturnType<typeof watchNFTs>> | null>(),
    [count, more] = useState(6)
  const network = realm(p)
  const list = p.nftWatch ?? []
  useEffect(() => {
    const ab = new AbortController()
    set(undefined)
    more(6)
    if (address)
      watchNFTs(address, ab.signal)
        .then((v) => {
          if (!ab.signal.aborted) set(v)
        })
        .catch(() => {
          if (!ab.signal.aborted) set(null)
        })
    return () => ab.abort()
  }, [address])
  return (
    <View style={{ gap: 10, padding: 14, backgroundColor: c.surface, borderRadius: 18 }}>
      <Touch
        label={t('watchTitle')}
        style={row}
        onPress={() => {
          open(!opened)
          pick(undefined)
          write('')
        }}
      >
        <Icon name="star" color={c.accent} />
        <T w={2} style={{ flex: 1 }}>
          {t('watchTitle')}
        </T>
        <T color={c.accent} size={13}>
          {network}
        </T>
        <Icon name={opened ? 'close' : 'go'} />
      </Touch>
      {opened && (
        <>
          {network === 'Mainnet' && <GnocchitoGallery t={t} />}
          <T size={14} color={c.muted}>
            {t('watchHelp')}
          </T>
          <Input
            value={input}
            onChangeText={write}
            editable={!busy}
            maxLength={40}
            placeholder={t('address')}
            accessibilityLabel={t('address')}
          />
          <Button
            alt
            disabled={!input.trim() || busy}
            icon="plus"
            label={t('watchAdd')}
            onPress={() => {
              Keyboard.dismiss()
              try {
                const item = watchAddress(network, input),
                  next = addWatch(list, item)
                if (next !== list) save(next)
                write('')
                set(undefined)
                pick(item)
              } catch {
                dialog(t('watchInvalid'))
              }
            }}
          />
          {list
            .filter((a) => a.network === network)
            .map((a) => (
              <Touch
                key={watchKey(a)}
                label={a.address}
                style={row}
                onPress={() => {
                  set(undefined)
                  pick(address === a ? undefined : a)
                }}
              >
                <T style={{ flex: 1 }} w={2} color={address?.address === a.address ? c.accent : c.text}>
                  {short(a.address)}
                </T>
                <Icon name="go" />
              </Touch>
            ))}
          {address && (
            <>
              <T select size={14}>
                {address.address}
              </T>
              {result ? (
                <>
                  <T color={c.accent} w={2}>
                    {network} · #{result.ledger} · {result.tokens.length} NFT
                  </T>
                  {!result.tokens.length ? (
                    <T>{t('watchEmpty')}</T>
                  ) : (
                    <T size={13} color={c.muted}>
                      {t('nftHint')}
                    </T>
                  )}
                  {result.tokens.slice(0, count).map((token) => (
                    <View key={token.id} style={row}>
                      <Artwork token={token} size={54} />
                      <View style={{ flex: 1, gap: 4 }}>
                        <T select size={12}>
                          {token.id}
                        </T>
                        <T select size={12} color={c.muted}>
                          {t('lineIssuer')} · {token.issuer}
                        </T>
                        <T size={12}>Taxon · {token.taxon ?? '—'}</T>
                      </View>
                    </View>
                  ))}
                  {result.tokens.length > count && (
                    <Button alt label={t('nftMore')} onPress={() => more(count + 6)} />
                  )}
                </>
              ) : (
                <T>{t(result === null ? 'readFailure' : 'wait')}</T>
              )}
              <Touch
                disabled={busy}
                label={t('remove')}
                onPress={() =>
                  dialog(t('remove'), address.address, [
                    { text: t('cancel'), style: 'cancel' },
                    {
                      text: t('remove'),
                      style: 'destructive',
                      onPress: () => {
                        save(list.filter((a) => watchKey(a) !== watchKey(address)))
                        pick(undefined)
                      },
                    },
                  ])
                }
              >
                <T color={toneColor(c, 'danger')}>{t('remove')}</T>
              </Touch>
            </>
          )}
        </>
      )}
    </View>
  )
}

export function NetworkSelector({
  network,
  busy,
  choose,
}: {
  network: Realm
  busy: boolean
  choose: (network: Realm) => void
}) {
  const c = useContext(Colors)
  return (
    <View style={row}>
      {(['Testnet', 'Mainnet'] as const).map((n) => (
        <View key={n} style={{ flex: 1 }}>
          <Touch
            selected={network === n}
            disabled={busy}
            label={n}
            style={{
              ...row,
              justifyContent: 'center',
              backgroundColor: network === n ? c.accent + '24' : c.surface,
              borderRadius: 16,
              borderColor: network === n ? c.accent : c.surface,
              borderWidth: 1,
            }}
            onPress={() => {
              if (network !== n) choose(n)
            }}
          >
            {network === n && <Icon name="check" size={16} color={c.accent} />}
            <T w={2} color={network === n ? c.accent : c.muted}>
              {n}
            </T>
          </Touch>
        </View>
      ))}
    </View>
  )
}
const blank = { mnemonic: '', passphrase: '' }
export function Wallets({
  p,
  t,
  busy,
  unlocked,
  choose,
  run,
}: Props & {
  unlocked: boolean
  choose: (network: Realm, account?: string, added?: Profile) => void
  run: (fn: (active: () => boolean) => Promise<void>, error: Key) => void
}) {
  const c = useContext(Colors),
    dialog = useContext(DialogContext),
    network = realm(p)
  const [backup, show] = useState<Words>(),
    [step, page] = useState<'list' | 'backup' | 'verify' | 'restore'>('list')
  const [words, type] = useState(blank),
    [answer, enter] = useState(''),
    [indices, set] = useState([0, 0])
  const list = wallets(p).filter((w) => realm(w) === network)
  function reset() {
    show(undefined)
    page('list')
    type(blank)
    enter('')
  }
  function create() {
    run(async (active) => {
      const fresh = generate(await entropy())
      const bytes = await entropy()
      if (active()) {
        set([bytes[0] % 24, bytes[1] % 12])
        show(fresh)
        page('backup')
      }
      bytes.fill(0)
    }, 'storage')
  }
  async function recover() {
    const input = backup ?? words
    Keyboard.dismiss()
    if (
      backup &&
      answer.toLowerCase().trim().split(/\s+/).join(' ') !==
        [backup.mnemonic.split(' ')[indices[0]], backup.passphrase.split(' ')[indices[1]]].join(' ')
    ) {
      dialog(t('verify'), t('invalid'))
      return
    }
    run(async (active) => {
      const added = await identify(input, network === 'Mainnet')
      if (!active()) return
      if (list.some((w) => walletId(w) === walletId(added))) {
        reset()
        dialog(t('walletAlready'))
        return
      }
      dialog(
        t('save') + ' · ' + network,
        added.account + '\n\n' + t('freeLocal'),
        [
          { text: t('cancel'), style: 'cancel' },
          {
            text: t('save'),
            onPress: () => {
              if (active()) {
                reset()
                choose(network, added.account, added)
              }
            },
          },
        ],
        'info'
      )
    }, 'invalid')
  }
  return (
    <Rise style={{ gap: 14 }}>
      <T w={2} size={24}>
        {t('wallets')}
      </T>
      {step === 'list' ? (
        <>
          <NetworkSelector network={network} busy={busy} choose={choose} />
          {p.mainnet && (
            <T color={toneColor(c, 'warning')} size={14}>
              {t(privateMode ? 'privateWarning' : 'mainReadOnly')}
            </T>
          )}
          {!list.length && <T>{t('emptyWallets')}</T>}
          {list.map((w) => (
            <Touch
              key={walletId(w)}
              selected={w.account === p.account}
              disabled={busy}
              label={w.account}
              style={{ ...row, backgroundColor: c.surface, borderRadius: 16, padding: 14 }}
              onPress={() => choose(network, w.account)}
            >
              <View style={{ flex: 1, gap: 4 }}>
                <T w={2}>
                  {w.persona?.name || short(w.account)} · {network}
                </T>
                <T size={13} color={c.muted}>
                  {w.account}
                </T>
                {!!w.pending && <T>{t('pending')}</T>}
              </View>
              <Icon name={p.account === w.account ? 'check' : 'go'} color={c.accent} />
            </Touch>
          ))}
          {p.mainnet && unlocked ? (
            <T color={toneColor(c, 'warning')}>{t('mainLock')}</T>
          ) : (
            (!p.mainnet || privateMode) && (
              <>
                <Button
                  disabled={busy}
                  label={t('newWallet') + ' · ' + network}
                  icon="plus"
                  onPress={create}
                />
                <Button disabled={busy} alt label={t('restore')} onPress={() => page('restore')} />
              </>
            )
          )}
        </>
      ) : (
        <>
          <T w={2} color={c.accent}>
            XRPL {network}
          </T>
          {step === 'backup' && backup ? (
            <>
              <T>{t('walletOffline')}</T>
              <T color={c.muted}>{t('seed')}</T>
              <T w={2}>{backup.mnemonic}</T>
              <T color={c.muted}>{t('pass')}</T>
              <T w={2}>{backup.passphrase}</T>
              <Button label={t('written')} onPress={() => page('verify')} />
            </>
          ) : (
            <>
              {step === 'verify' ? (
                <>
                  <T>{t('walletVerify')}</T>
                  <T>
                    {t('seed')} · #{indices[0] + 1}
                    {'\n'}
                    {t('pass')} · #{indices[1] + 1}
                  </T>
                  <Input
                    secureTextEntry
                    value={answer}
                    onChangeText={enter}
                    placeholder={t('wordPair')}
                    accessibilityLabel={t('wordPair')}
                  />
                </>
              ) : (
                <>
                  <T>{t('walletRestore')}</T>
                  <BackupFields words={words} change={type} t={t} />
                </>
              )}
              <Button
                label={t('verify')}
                disabled={busy || (backup ? !answer.trim() : !readyWords(words))}
                onPress={recover}
              />
            </>
          )}
          <Button alt label={t('cancel')} disabled={busy} onPress={reset} />
        </>
      )}
    </Rise>
  )
}
