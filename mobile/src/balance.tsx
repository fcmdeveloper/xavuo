import React, { useContext, useEffect, useState } from 'react'
import { View } from 'react-native'
import type { Profile } from './core'
import { Colors } from './motion'
import { Button, T, spread } from './ui'
import type { Tr } from './workspace'
import { usage, wallet, xrp } from './wallet'

export function Balance({
  p,
  t,
  reload,
  done,
  activate,
  busy,
}: {
  activate: () => void
  busy: boolean
  p: Profile
  t: Tr
  reload: number
  done: (pulling: false) => void
}) {
  const c = useContext(Colors)
  const [data, show] = useState<Awaited<ReturnType<typeof wallet>> | 'error'>()
  useEffect(() => {
    let active = true
    show(undefined)
    wallet(p.account, () => active)
      .then((v) => {
        if (active) show(v)
      })
      .catch(() => {
        if (active) show('error')
      })
      .finally(() => {
        if (active) done(false)
      })
    return () => {
      active = false
    }
  }, [reload, p.account, done])
  const { sent, fees, missing } = usage(p)
  return (
    <View style={{ backgroundColor: c.surface, borderRadius: 20, padding: 18, gap: 10 }}>
      <View style={spread}>
        <T w={2}>XRPL {p.mainnet ? 'Mainnet' : 'Testnet'}</T>
        {!!data && data !== 'error' && (
          <T color={c.muted} size={12}>
            #{data.ledger}
          </T>
        )}
      </View>
      {data && data !== 'error' ? (
        <>
          <T color={c.muted}>{t('available')}</T>
          <T color={c.accent} size={27} w={2}>
            {xrp(data.available)}
          </T>
          <T size={14}>
            {t('balance')} · {xrp(data.balance)}
          </T>
          <T size={14}>
            {t('reserve')} · {xrp(data.reserve)}
          </T>
        </>
      ) : (
        <T>{t(data === undefined ? 'checking' : data === null ? 'unfundedWallet' : 'disconnected')}</T>
      )}
      {p.mainnet && (
        <T size={14} color={c.muted}>
          {t('noWithdraw')}
        </T>
      )}
      {data === null && !p.mainnet && <Button disabled={busy} label={t('faucet')} onPress={activate} />}
      <T size={14} w={2}>
        {t('chatUsage')}
      </T>
      <T size={14}>
        {String(sent)} × 1 drop · {t('knownFees')} {xrp(fees)}
      </T>
      {missing > 0 && (
        <T size={12} color={c.muted}>
          {t('missingFees')} · {missing}
        </T>
      )}
    </View>
  )
}
