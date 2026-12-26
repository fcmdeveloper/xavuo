import React, { useContext, useState, useMemo } from 'react'
import { View, Share, Keyboard } from 'react-native'
import Svg, { Path } from 'react-native-svg'
import qrcode from 'qrcode-generator'
import { mine, publicCode } from './envelope'
import { Colors, Icon, Rise, Touch } from './motion'
import { T, row, Button } from './ui'
import type { Profile } from './core'
import type { Tr } from './workspace'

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

export function ContactCode({ p, t }: { p: Profile; t: Tr }) {
  const [open, reveal] = useState(false)
  const [failed, fail] = useState(false)
  const c = useContext(Colors)
  const code = useMemo(() => {
    if (!open) return
    try {
      return publicCode(mine(p))
    } catch {
      return
    }
  }, [open, p.account, p.pin, p.keys])
  return (
    <View style={{ backgroundColor: c.surface, borderRadius: 18, paddingHorizontal: 16, paddingVertical: 6 }}>
      <Touch
        label={t('myCode')}
        selected={open}
        style={row}
        onPress={() => {
          Keyboard.dismiss()
          fail(false)
          reveal(!open)
        }}
      >
        <Icon name="qr" color={c.accent} />
        <T w={2} style={{ flex: 1 }}>
          {t('myCode')}
        </T>
        <Icon name={open ? 'close' : 'go'} color={c.accent} />
      </Touch>
      {open &&
        (code ? (
          <Rise style={{ gap: 14, paddingVertical: 12 }}>
            <QR code={code} />
            <T color={c.accent} size={14} w={1} style={{ textAlign: 'center' }} select>
              {p.pin.match(/.{4}/g)?.join(' ')}
            </T>
            <T color={c.muted} size={14}>
              {t('codeHelp')}
            </T>
            <Button
              label={t('shareCode')}
              icon="go"
              onPress={async () => {
                fail(false)
                try {
                  await Share.share({ message: code })
                } catch {
                  fail(true)
                }
              }}
            />
            {failed && <T>{t('shareError')}</T>}
            <T size={12} select color={c.muted}>
              {code}
            </T>
          </Rise>
        ) : (
          <T>{t('wrong')}</T>
        ))}
    </View>
  )
}
