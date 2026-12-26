import React, { useContext, useState } from 'react'
import { View } from 'react-native'
import { Colors, Icon, Touch } from './motion'
import { T, row } from './ui'
import { endpoints } from './realms'
import type { Tr } from './workspace'

const entries = [
  ['shield', 'deviceData', 'deviceDetails'],
  ['network', 'ledgerData', 'ledgerDetails'],
  ['star', 'artData', 'artDetails'],
  ['plus', 'testFunds', 'testDetails'],
  ['messages', 'localAlerts', 'alertDetails'],
  ['shield', 'moveTitle', 'moveNotice'],
] as const

export function ConnectionGuide({ t }: { t: Tr }) {
  const c = useContext(Colors)
  const [expanded, show] = useState<number>()
  const hosts = [
    [],
    (['Testnet', 'Mainnet'] as const).map(
      (net) =>
        net +
        ' · ' +
        endpoints(net)
          .map((url) => url.split('/')[2])
          .join(' · ')
    ),
    ['ipfs.filebase.io', 'ipfs.aleph.cloud', 'gateway.pinata.cloud'],
    ['faucet.altnet.rippletest.net'],
    [endpoints('Testnet')[0].split('/')[2]],
    [],
  ]
  return (
    <View style={{ gap: 10 }}>
      <T size={21} w={2}>
        {t('connectionsTitle')}
      </T>
      <View style={{ backgroundColor: c.surface, borderRadius: 18, padding: 16, gap: 8 }}>
        <T size={17} w={2} color={c.accent}>
          {t('noServers')}
        </T>
        <T size={15}>{t('noCloud')}</T>
      </View>
      {entries.map(([icon, label, detail], i) => {
        const open = expanded === i
        return (
          <View
            key={label}
            style={{
              borderRadius: 16,
              paddingHorizontal: 14,
              paddingVertical: 4,
              backgroundColor: c.surface,
            }}
          >
            <Touch label={t(label)} selected={open} style={row} onPress={() => show(open ? undefined : i)}>
              <Icon name={icon} size={20} color={c.accent} />
              <T style={{ flex: 1 }} w={2} size={15}>
                {t(label)}
              </T>
              <Icon name={open ? 'close' : 'info'} size={19} color={c.accent} />
            </Touch>
            {open && (
              <View style={{ gap: 8, paddingBottom: 12 }}>
                <T size={15}>{t(detail)}</T>
                {hosts[i].map((host) => (
                  <T key={host} size={13} color={c.muted}>
                    {host}
                  </T>
                ))}
              </View>
            )}
          </View>
        )
      })}
    </View>
  )
}
