import React, { useContext, useState } from 'react'
import { View } from 'react-native'
import { Colors, Touch, Icon, Rise } from './motion'
import { T, row, spread } from './ui'
import { DialogContext } from './dialog'
import type { Tr } from './workspace'
const steps = [
  ['messages', 'journeyA', 'storyA'],
  ['lock', 'journeyB', 'storyB'],
  ['network', 'journeyC', 'storyC'],
  ['shield', 'journeyD', 'storyD'],
] as const
export function MessageJourney({ t }: { t: Tr }) {
  const c = useContext(Colors),
    dialog = useContext(DialogContext)
  const [at, move] = useState(0)
  const [icon, title, text] = steps[at]
  return (
    <View style={{ backgroundColor: c.surface, paddingHorizontal: 16, borderRadius: 22, paddingBottom: 8 }}>
      <View style={spread}>
        <T w={2} size={17} style={{ flex: 1 }}>
          {t('journey')}
        </T>
        <Touch
          label={t('journeyMore')}
          onPress={() => dialog(t('journeyMore'), t('journeyKeys'), [], 'info')}
        >
          <Icon name="info" color={c.accent} />
        </Touch>
      </View>
      <View style={{ ...row, gap: 4 }}>
        {steps.map(([symbol, name], i) => (
          <React.Fragment key={name}>
            {i > 0 && (
              <View style={{ height: 2, flex: 1, backgroundColor: i <= at ? c.accent : c.muted + '66' }} />
            )}
            <Touch
              label={t(name)}
              selected={i === at}
              onPress={() => move(i)}
              style={{ backgroundColor: i === at ? c.accent : c.background, borderRadius: 18 }}
            >
              <Icon name={symbol} color={i === at ? c.onAccent : i < at ? c.accent : c.muted} />
            </Touch>
          </React.Fragment>
        ))}
      </View>
      <Rise key={title} style={{ gap: 10, paddingTop: 14 }}>
        <View
          style={{
            ...row,
            alignSelf: at === 3 ? 'flex-start' : 'flex-end',
            backgroundColor: c.background,
            borderRadius: 16,
            paddingVertical: 9,
            paddingHorizontal: 14,
          }}
        >
          <Icon name={icon} color={c.accent} size={17} />
          <T w={2} color={c.accent} size={14}>
            {at === 2 ? 'XRPL · 1 drop · 8F…C2' : at === 1 ? '8F 3A  …  71 C2' : t('helloExample')}
          </T>
        </View>
        <T w={2} size={18}>
          {t(title)}
        </T>
        <T size={15}>{t(text)}</T>
      </Rise>
      <View style={spread}>
        <Touch label={t('back')} disabled={at === 0} onPress={() => move(at - 1)}>
          <Icon name="back" color={c.muted} />
        </Touch>
        <T size={13} color={c.muted}>
          {at + 1} / 4
        </T>
        <Touch label={t(at === 3 ? 'again' : 'next')} onPress={() => move((at + 1) % 4)} style={row}>
          <T color={c.accent} w={2}>
            {t(at === 3 ? 'again' : 'next')}
          </T>
          <Icon name={at === 3 ? 'recover' : 'go'} color={c.accent} />
        </Touch>
      </View>
    </View>
  )
}
