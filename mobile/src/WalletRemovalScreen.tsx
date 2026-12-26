import React, { useContext, useEffect, useState } from 'react'
import { Switch, View } from 'react-native'
import { Authorization } from './Authorization'
import { T, Button, row } from './ui'
import { Icon, Colors } from './motion'
import { toneColor } from './dialog'
import { network } from './transport'
import { realm } from './realms'
import type { Profile } from './core'
import type { Tr } from './workspace'
import { holdings, pendingWrites, type Holdings } from './walletRemoval'

type Props = {
  target: Profile
  last: boolean
  t: Tr
  busy: boolean
  bio: boolean
  backup: () => void
  cancel: () => void
  remove: (pin: string) => void
}
export function WalletRemovalScreen({ target, last, t, busy, bio, backup, cancel, remove }: Props) {
  const c = useContext(Colors),
    danger = toneColor(c, 'danger'),
    warning = toneColor(c, 'warning')
  const [assets, set] = useState<Holdings | null>(),
    [refresh, retry] = useState(0)
  const [confirmed, confirm] = useState(false),
    [unknownOK, allowUnknown] = useState(false),
    [queueOK, allowQueue] = useState(false)
  const pending = pendingWrites(target)
  useEffect(() => {
    let open = true
    const active = () => open
    const timer = setTimeout(() => {
      open = false
      set(null)
    }, 20000)
    network(active, (call, min) => holdings(call, target.account, min), true)
      .then((result) => {
        if (open) set(result)
      })
      .catch(() => {
        if (open) set(null)
      })
      .finally(() => clearTimeout(timer))
    return () => {
      open = false
      clearTimeout(timer)
    }
  }, [target.account, refresh])
  const unknown = assets === null || !!(assets?.funded && (assets.nfts === null || assets.tokens === null))
  const ready = assets !== undefined && (!unknown || unknownOK) && (!pending || queueOK) && confirmed
  const check = (text: string, value: boolean, toggle: (value: boolean) => void) => (
    <View style={{ ...row, minHeight: 48 }}>
      <Switch accessibilityLabel={text} value={value} onValueChange={toggle} disabled={busy} />
      <T style={{ flex: 1 }} size={15}>
        {text}
      </T>
    </View>
  )
  return (
    <View style={{ gap: 16 }}>
      <View style={row}>
        <Icon name="trash" color={danger} />
        <T style={{ flex: 1 }} w={2} size={22}>
          {t('removeDevice')}
        </T>
      </View>
      <View style={{ borderRadius: 16, padding: 16, backgroundColor: c.surface, gap: 8 }}>
        <T color={c.accent} w={2}>
          XRPL {realm(target)}
          {target.persona?.name ? ' · ' + target.persona.name : ''}
        </T>
        <T select size={15}>
          {target.account}
        </T>
        {assets === undefined && <T color={c.muted}>{t('checking')}</T>}
        {assets &&
          (!assets.funded ? (
            <T>{t('unfundedWallet')}</T>
          ) : (
            <>
              {assets.hasValue && (
                <T w={2} color={warning}>
                  {t('removeAssets')}
                </T>
              )}
              <T w={2} size={20}>
                {assets.balance}
              </T>
              <T size={14}>
                {t('removeTokens')} · {assets.tokens ?? '—'} NFT · {assets.nfts ?? '—'}
              </T>
            </>
          ))}
        {unknown && (
          <>
            <T color={warning}>{t('removeUnknown')}</T>
            <Button
              alt
              label={t('retry')}
              disabled={busy}
              onPress={() => {
                confirm(false)
                allowUnknown(false)
                set(undefined)
                retry((n) => n + 1)
              }}
            />
          </>
        )}
      </View>
      <T>{t('removeWhat')}</T>
      {last && (
        <T color={c.muted} size={14}>
          {t('removeLast')}
        </T>
      )}
      <View style={{ borderRadius: 16, padding: 16, gap: 10, backgroundColor: warning + '14' }}>
        <T color={warning} w={1}>
          {t('removeRecovery')}
        </T>
        {pending ? (
          <T color={warning}>{t('removePending')}</T>
        ) : target.keys || target.fundsKey ? (
          <Button alt icon="shield" disabled={busy} label={t('removeOneCopy')} onPress={backup} />
        ) : (
          <T>{t('moveMissing')}</T>
        )}
      </View>
      {unknown && check(t('removeUnverified'), unknownOK, allowUnknown)}
      {pending && check(t('removeQueued'), queueOK, allowQueue)}
      {check(t('removeCheck'), confirmed, confirm)}
      {ready && (
        <Authorization
          destructive
          t={t}
          bio={bio}
          busy={busy}
          label={t('removeDevice')}
          run={(pin) => {
            if (ready) remove(pin)
          }}
        />
      )}
      <Button alt label={t('cancel')} disabled={busy} onPress={cancel} />
    </View>
  )
}
