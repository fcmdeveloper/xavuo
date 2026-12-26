import React, { useContext, useEffect, useState } from 'react'
import { View } from 'react-native'
import type { Profile } from './core'
import { Colors, Icon, Touch } from './motion'
import { DialogContext } from './dialog'
import { Button, T, row, spread } from './ui'
import type { Tr } from './workspace'
import { formatCount, usage, wallet, xrp } from './wallet'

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
  const dialog = useContext(DialogContext)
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
  const estimate = data && data !== 'error' ? data.estimate : undefined
  const capacity = estimate
    ? '≈ ' + formatCount(estimate.count) + ' ' + t(estimate.count === 1n ? 'capacityOne' : 'capacityMany')
    : t('capacityUnavailable')
  function explain() {
    const detail = estimate
      ? '1 drop + ' + estimate.fee + ' drops = ' + xrp(estimate.perMessage) + '\n\n' + t('capacityHelp')
      : t('capacityFeeHelp')
    dialog(t('messageCapacity'), detail, [], 'info')
  }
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
          <Touch
            label={capacity + ' · ' + t('details')}
            onPress={explain}
            style={{ ...row, gap: 8, marginVertical: -6 }}
          >
            <Icon name="messages" size={18} color={estimate ? c.accent : c.muted} />
            <T size={15} w={1} style={{ flex: 1 }} color={estimate ? c.text : c.muted}>
              {capacity}
            </T>
            <Icon name="info" size={18} color={c.muted} />
          </Touch>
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
