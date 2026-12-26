import React, { useContext, useEffect, useState } from 'react'
import { View, Keyboard, ScrollView } from 'react-native'
import { Colors, Icon, Rise, Touch } from './motion'
import { T, row, Input, Button } from './ui'
import { DialogContext, toneColor } from './dialog'
import { RestoreWallet } from './backup'
import { identify, financialKey, type RecoveryMode, type Words, type Profile } from './core'
import { realm, walletId, wallets, privateMode, type Realm } from './realms'
import type { Tr } from './workspace'
import type { Key } from './i18n'
import { Artwork, GnocchitoGallery } from './NFTChoice'
import { watchNFTs, addWatch, watchKey, watchAddress, type WatchAddress } from './nftWatch'
import { short } from './social'
import { Avatar } from './avatar'
import { dark, light } from './avatars'
import { themes } from './brand'
import type { quickWallets } from './realms'

export function WalletChoices({
  choices,
  network,
  t,
  onPick,
}: {
  choices: ReturnType<typeof quickWallets>
  network: Realm
  t: Tr
  onPick: (account: string) => void
}) {
  const c = useContext(Colors)
  const colors = c.background === themes.dark.background ? dark : light
  return (
    <ScrollView style={{ flexShrink: 1 }} contentContainerStyle={{ gap: 8 }} alwaysBounceVertical={false}>
      <T w={1} size={14} color={c.muted}>
        XRPL {network}
      </T>
      {choices.map(({ account, name, avatar, color, selected, fundsOnly }) => {
        const ink = colors[color]
        const kind = fundsOnly ? t('fundsOnly') : ''
        return (
          <Touch
            key={account}
            label={[name, account, kind].filter(Boolean).join(', ')}
            selected={selected}
            onPress={() => onPick(account)}
            style={{
              ...row,
              gap: 10,
              padding: 12,
              borderRadius: 16,
              backgroundColor: selected ? ink + '14' : c.surface,
              borderColor: selected ? ink : 'transparent',
              borderWidth: 1,
            }}
          >
            <Avatar index={avatar} size={36} />
            <View style={{ flex: 1, gap: 3 }}>
              {!!name && (
                <T w={2} limit={1}>
                  {name}
                </T>
              )}
              <T w={1} color={ink} size={14}>
                {short(account)}
              </T>
              {!!kind && (
                <T size={12} color={c.muted}>
                  {kind}
                </T>
              )}
            </View>
            {selected && <Icon name="check" color={ink} size={20} />}
          </Touch>
        )
      })}
    </ScrollView>
  )
}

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
          <T w={1}>{t('address')}</T>
          <Input
            value={input}
            onChangeText={write}
            editable={!busy}
            maxLength={40}
            placeholder={t('pasteWallet')}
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
export function Wallets({
  p,
  t,
  busy,
  unlocked,
  create,
  choose,
  manage,
  settings,
  run,
}: Props & {
  unlocked: boolean
  create: () => void
  choose: (network: Realm, account?: string, added?: Profile) => void
  manage: (id: string, copy: boolean) => void
  settings: (id: string) => void
  run: (fn: (active: () => boolean) => Promise<void>, error: Key) => void
}) {
  const c = useContext(Colors),
    dialog = useContext(DialogContext),
    network = realm(p)
  const [step, page] = useState<'list' | 'restore'>('list')
  const list = wallets(p).filter((w) => realm(w) === network)
  function menu(w: Profile) {
    const id = walletId(w)
    dialog(t('walletMenu'), network + ' · ' + w.account, [
      ...(w.keys && (!w.mainnet || privateMode)
        ? [{ text: t('walletSettings'), icon: 'settings' as const, onPress: () => settings(id) }]
        : []),
      ...(financialKey(w)
        ? [{ text: t('removeOneCopy'), icon: 'shield' as const, onPress: () => manage(id, true) }]
        : []),
      { text: t('removeDevice'), icon: 'trash', style: 'destructive', onPress: () => manage(id, false) },
      { text: t('cancel'), style: 'cancel' },
    ])
  }
  function reset() {
    page('list')
  }
  function recover(words: Words, mode: RecoveryMode) {
    Keyboard.dismiss()
    run(async (active) => {
      const added = await identify(words, network === 'Mainnet', mode)
      if (!active()) return
      if (list.some((w) => walletId(w) === walletId(added))) {
        reset()
        dialog(t('walletAlready'))
        return
      }
      dialog(
        t('save') + ' · ' + network,
        [
          added.account,
          ...(added.pin ? [t('fingerprint'), added.pin, t('identityHint')] : [t('checkFundsAddress')]),
          t('freeLocal'),
        ].join('\n\n'),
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
          {p.mainnet && !privateMode && (
            <T color={toneColor(c, 'warning')} size={14}>
              {t('mainReadOnly')}
            </T>
          )}
          {!list.length && <T>{t('emptyWallets')}</T>}
          {list.map((w) => (
            <View
              key={walletId(w)}
              style={{ ...row, gap: 0, backgroundColor: c.surface, borderRadius: 16, paddingRight: 4 }}
            >
              <View style={{ flex: 1 }}>
                <Touch
                  selected={w.account === p.account}
                  disabled={busy}
                  label={w.account}
                  style={{ ...row, paddingVertical: 14, paddingLeft: 14, gap: 6 }}
                  onPress={() => choose(network, w.account)}
                >
                  <View style={{ flex: 1, gap: 4 }}>
                    <T w={2}>
                      {w.persona?.name || short(w.account)} · {network}
                    </T>
                    <T size={13} color={c.muted}>
                      {w.account}
                    </T>
                    <T size={13} color={c.accent}>
                      {t(
                        w.recovery === 'funds'
                          ? 'fundsOnly'
                          : w.recovery === 'split'
                            ? 'fullWallet'
                            : 'legacyWallet'
                      )}
                    </T>
                    {!!w.pending && <T>{t('pending')}</T>}
                  </View>
                  {p.account === w.account && <Icon name="check" size={19} color={c.accent} />}
                </Touch>
              </View>
              <Touch
                label={t('walletMenu') + ' · ' + w.account}
                disabled={busy}
                style={{ width: 48, minHeight: 52, alignItems: 'center', justifyContent: 'center' }}
                onPress={() => menu(w)}
              >
                <Icon name="menu" color={c.text} />
              </Touch>
            </View>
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
          <RestoreWallet t={t} busy={busy} restore={recover} />
          <Button alt label={t('cancel')} disabled={busy} onPress={reset} />
        </>
      )}
    </Rise>
  )
}
