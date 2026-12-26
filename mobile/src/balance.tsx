import React, { useContext, useEffect, useState } from 'react'
import { View } from 'react-native'
import type { Profile } from './core'
import { Colors } from './motion'
import { Button, T, spread } from './ui'
import type { Tr } from './workspace'
import { usage, wallet, xrp } from './wallet'

export function Balance({ p, t }: { p: Profile; t: Tr }) {
  const c = useContext(Colors)
  const [reload, refresh] = useState(0)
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
    return () => {
      active = false
    }
  }, [reload, p.account])
  const { sent, fees, missing } = usage(p)
  return (
    <View style={{ backgroundColor: c.surface, borderRadius: 20, padding: 18, gap: 10 }}>
      <View style={spread}>
        <T w={2}>XRPL Testnet</T>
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
      <Button
        alt
        label={t('refresh')}
        icon="recover"
        disabled={data === undefined}
        onPress={() => refresh((x) => x + 1)}
      />
    </View>
  )
}
