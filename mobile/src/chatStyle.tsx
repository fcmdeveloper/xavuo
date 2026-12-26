import React, { useContext, useState } from 'react'
import { View, StyleSheet, ScrollView } from 'react-native'
import Svg, { Path, G } from 'react-native-svg'
import { Colors, Touch, Icon, Rise } from './motion'
import { T, row } from './ui'
import type { Profile } from './core'
import type { Tr } from './workspace'

type Style = NonNullable<Profile['chatStyle']>
const shades = ['mint', 'ocean', 'iris', 'rose', 'honey'] as const
const textures = ['solid', 'XRP', 'waves', 'stars', 'grid'] as const
const light = ['#18775A', '#135DA4', '#6248AB', '#A33860', '#925113']
const dark = ['#A3F4CE', '#91D7FF', '#C9B8FF', '#FFB3C9', '#FFD18D']
const glyphs = [
  '',
  'M-13 -10h2l7 7q4 4 8 0l7 -7h2M-13 10h2l7 -7q4 -4 8 0l7 7h2',
  'M-16 -3q4 -5 8 0t8 0t8 0t8 0M-16 4q4 -5 8 0t8 0t8 0t8 0',
  'M0 -10Q0 0 10 0Q0 0 0 10Q0 0 -10 0Q0 0 0 -10ZM12 -10h2M13 -11v2',
  'M-9 0 0 -9 9 0 0 9ZM-3 0 0 -3 3 0 0 3Z',
]
function valid(n?: number) {
  return n !== undefined && Number.isInteger(n) && n >= 0 && n < 5 ? n : 0
}
const StyleContext = React.createContext({ color: 0, pattern: 0, palette: dark })
export function ChatStyleProvider({
  profile,
  dark: isDark,
  children,
}: React.PropsWithChildren<{ profile?: Profile; dark: boolean }>) {
  const style = profile?.chatStyle
  return (
    <StyleContext.Provider
      value={{ color: valid(style?.color), pattern: valid(style?.pattern), palette: isDark ? dark : light }}
    >
      {children}
    </StyleContext.Provider>
  )
}
const motifs = Array.from({ length: 18 }, (_, y) =>
  Array.from({ length: 9 }, (_, x) => 'translate(' + ((y % 2 ? 50 : 14) + x * 72) + ' ' + (18 + y * 62) + ')')
).flat()
const Paper = React.memo(function Paper({ pattern, color }: { pattern: number; color: string }) {
  if (!pattern) return null
  return (
    <View
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, { overflow: 'hidden', backgroundColor: color + '06' }]}
    >
      <Svg width={640} height={1120}>
        <G
          stroke={color}
          opacity={0.11}
          strokeWidth={pattern === 1 ? 2.5 : 1.6}
          strokeLinecap="round"
          fill="none"
        >
          {motifs.map((position) => (
            <Path key={position} transform={position} d={glyphs[pattern]} />
          ))}
        </G>
      </Svg>
    </View>
  )
})
export function ChatCanvas({ children }: React.PropsWithChildren) {
  const c = useContext(Colors)
  const { palette, color, pattern } = useContext(StyleContext)
  return (
    <View style={{ flex: 1 }}>
      <Paper pattern={pattern} color={palette[color]} />
      <Colors.Provider value={{ ...c, accent: palette[color] }}>{children}</Colors.Provider>
    </View>
  )
}

export function ChatStyles({ t, busy, save }: { t: Tr; busy: boolean; save: (s: Style) => void }) {
  const [open, show] = useState(false)
  const c = useContext(Colors)
  const { palette, color, pattern } = useContext(StyleContext)
  const name = (n: number) =>
    textures[n] === 'XRP' ? 'XRP' : t(textures[n] as Exclude<(typeof textures)[number], 'XRP'>)
  return (
    <>
      <Touch label={t('customChat')} selected={open} onPress={() => show(!open)} style={row}>
        <T style={{ flex: 1 }} size={15} w={1}>
          {t('customChat')}
        </T>
        <View style={{ width: 20, height: 20, borderRadius: 10, backgroundColor: palette[color] }} />
        <Icon name={open ? 'close' : 'go'} size={18} color={c.muted} />
      </Touch>
      {open && (
        <Rise style={{ gap: 10, paddingBottom: 12 }}>
          <View
            style={{
              padding: 12,
              gap: 8,
              backgroundColor: c.background,
              borderRadius: 16,
              overflow: 'hidden',
            }}
          >
            <Paper pattern={pattern} color={palette[color]} />
            <View
              style={{
                alignSelf: 'flex-start',
                padding: 10,
                borderRadius: 15,
                borderBottomLeftRadius: 4,
                backgroundColor: c.surface,
              }}
            >
              <T size={14}>{t('hello')}</T>
            </View>
            <View
              style={{
                alignSelf: 'flex-end',
                padding: 10,
                borderRadius: 15,
                borderBottomRightRadius: 4,
                backgroundColor: palette[color],
              }}
            >
              <T size={14} color={c.onAccent}>
                {t('reply')}
              </T>
            </View>
          </View>
          <T size={14} w={1}>
            {t('chatColor')} · {t(shades[color])}
          </T>
          <View style={{ ...row, justifyContent: 'space-between', gap: 0, flexWrap: 'wrap' }}>
            {shades.map((key, i) => (
              <Touch
                key={key}
                label={t(key)}
                selected={color === i}
                disabled={busy}
                onPress={() => save({ pattern, color: i })}
              >
                <View
                  style={{
                    width: 34,
                    height: 34,
                    borderRadius: 17,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: palette[i],
                  }}
                >
                  {i === color && <Icon name="check" size={20} color={c.onAccent} />}
                </View>
              </Touch>
            ))}
          </View>
          <T size={14} w={1}>
            {t('wallpaper')} · {name(pattern)}
          </T>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
            {textures.map((id, i) => (
              <Touch
                key={id}
                label={name(i)}
                selected={pattern === i}
                disabled={busy}
                onPress={() => save({ color, pattern: i })}
                style={{
                  width: 60,
                  height: 60,
                  borderRadius: 13,
                  borderWidth: 2,
                  borderColor: pattern === i ? palette[color] : 'transparent',
                  backgroundColor: c.background,
                }}
              >
                {i === 0 ? (
                  <T size={12}>{name(i)}</T>
                ) : (
                  <Svg width={34} height={34}>
                    <Path
                      transform="translate(17 17)"
                      d={glyphs[i]}
                      stroke={palette[color]}
                      strokeWidth={2}
                      fill="none"
                      strokeLinecap="round"
                    />
                  </Svg>
                )}
              </Touch>
            ))}
          </ScrollView>
        </Rise>
      )}
    </>
  )
}
