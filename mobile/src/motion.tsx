import React, { useContext, useEffect, useRef, useState } from 'react'
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Pressable,
  View,
  Text,
  type ViewStyle,
  type StyleProp,
} from 'react-native'
import Svg, { Circle, Path } from 'react-native-svg'
import { symbol, themes } from './brand'
import { tap } from './device'

type Palette = { [K in keyof typeof themes.dark]: string }
export const Colors = React.createContext<Palette>(themes.dark)
export const Reduced = React.createContext(true)
export const Haptics = React.createContext(true)
export const font = ['Inter-Regular', 'Inter-Medium', 'Inter-SemiBold', 'Inter-Bold']
export function useReduced() {
  const [reduced, set] = useState<boolean>()
  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled()
      .then(set)
      .catch(() => set(true))
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', set)
    return () => sub.remove()
  }, [])
  return reduced
}

const paths = {
  vault:
    'M6 3H18Q21 3 21 6V18Q21 21 18 21H6Q3 21 3 18V6Q3 3 6 3ZM12 8a4 4 0 1 1 0 8 4 4 0 1 1 0-8M12 11v2M3 8H2M3 16H2',
  star: 'M12 3l2.9 5.9 6.5 1-4.7 4.6 1.1 6.5-5.8-3.1L6.2 21l1.1-6.5-4.7-4.6 6.5-1Z',
  folder: 'M3 7V5Q3 3 5 3H9L12 6H19Q21 6 21 8V18Q21 20 19 20H5Q3 20 3 18ZM3 10H21',
  archive: 'M3 4H21V9H3ZM5 9V19Q5 21 7 21H17Q19 21 19 19V9M10 13H14',
  search: 'M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0ZM16 16l6 6',
  chevronDown: 'M6 9l6 6 6-6',
  arrowUp: 'M12 20V4M5 11l7-7 7 7',
  invoice: 'M5 3h14v18l-3.5-2-3.5 2-3.5-2L5 21ZM15 8h-4a1.5 1.5 0 0 0 0 3h2a1.5 1.5 0 0 1 0 3H9m3-8v2m0 6v2',
  time: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l3 2',
  info: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 11v6M12 7v.3',
  warning: 'M10 4Q12 .8 14 4L22 18Q23 21 20 21H4Q1 21 2 18ZM12 9v5M12 17v.3',
  copy: 'M9 9h12v12H9zM15 6V3H3v12h3',
  qr: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h3v3h-3zM21 14v3m-4 4h4M6.5 6.5h.1m10.9 0h.1m-11.1 11h.1',
  menu: 'M12 5v.4M12 11.8v.4M12 18.6v.4',
  more: 'M5 12h.2M12 12h.2M19 12h.2',
  back: 'M14 5l-7 7 7 7',
  go: 'M4 12h16m-7-7 7 7-7 7',
  recover: 'M3 11a9 9 0 1 1 2 7M3 5v6h6M12 7v5l3 2',
  poll: 'M4 20h16M6 16V9m6 7V4m6 12v-5',
  network: 'M3 18v-2m6 2v-6m6 6V8m6 10V4',
  lock: 'M7 10V7a5 5 0 0 1 10 0v3m-11 0h12a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2M12 14v3',
  shield: 'M12 2 3.5 5.5V11q0 7 8.5 11 8.5-4 8.5-11V5.5ZM8.5 11.5l2.5 2.5 4.5-5',
  messages: 'M21 11.5a9 9 0 0 1-9 9q-2 0-4-1L3 21l1.5-5A9 9 0 1 1 21 11.5ZM8 10h8m-8 4h5',
  notes: 'M6 3h12a2 2 0 0 1 2 2v10l-6 6H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Zm8 18v-6h6M8 8h8m-8 4h4',
  contacts: 'M12 12a4.5 4.5 0 1 0 0-9 4.5 4.5 0 1 0 0 9ZM4 21a8 6 0 0 1 16 0',
  groups: 'M9 12a4 4 0 1 0 0-8 4 4 0 1 0 0 8ZM2 20a7 5 0 0 1 14 0M16.5 4a4 4 0 0 1 0 8M18 15.5q4 1 4 4.5',
  plus: 'M5 12h14M12 5v14',
  check: 'M4 12l5 5L20 6',
  doubleCheck: 'M1 12l5 5L17 6M11 16l1 1L23 6',
  settings:
    'M3 6h4m4 0h10M3 12h10m4 0h4M3 18h6m4 0h8M11 6a2 2 0 1 1-4 0 2 2 0 1 1 4 0Zm6 6a2 2 0 1 1-4 0 2 2 0 1 1 4 0Zm-4 6a2 2 0 1 1-4 0 2 2 0 1 1 4 0Z',
  close: 'M6 6l12 12M6 18 18 6',
  trash: 'M3 6h18M5 6l1 15h12l1-15M9 6V3h6v3m-5 4v7m4-7v7',
}
export type Glyph = keyof typeof paths
export function Icon({ name, color, size = 22 }: { name: Glyph; color?: string; size?: number }) {
  const c = useContext(Colors)
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path
        d={paths[name]}
        stroke={color ?? c.text}
        strokeWidth={1.9}
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
    </Svg>
  )
}

export function Touch({
  children,
  label,
  onPress,
  style,
  disabled,
  selected,
}: React.PropsWithChildren<{
  label: string
  onPress: () => void
  style?: StyleProp<ViewStyle>
  disabled?: boolean
  selected?: boolean
}>) {
  const reduced = useContext(Reduced),
    haptics = useContext(Haptics)
  const s = useRef(new Animated.Value(1)).current
  function press(v: number) {
    if (!reduced) Animated.spring(s, { toValue: v, useNativeDriver: true, speed: 42, bounciness: 5 }).start()
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled, selected }}
      onPressIn={() => press(0.95)}
      onPressOut={() => press(1)}
      disabled={disabled}
      onPress={() => {
        if (haptics) tap()
        onPress()
      }}
    >
      <Animated.View
        style={[
          { minHeight: 48, minWidth: 48, alignItems: 'center', justifyContent: 'center' },
          style,
          { opacity: disabled ? 0.45 : 1, transform: [{ scale: s }] },
        ]}
      >
        {children}
      </Animated.View>
    </Pressable>
  )
}

export function Rise({
  children,
  delay = 0,
  style,
}: React.PropsWithChildren<{ delay?: number; style?: StyleProp<ViewStyle> }>) {
  const reduced = useContext(Reduced)
  const a = useRef(new Animated.Value(reduced ? 1 : 0)).current
  useEffect(() => {
    if (reduced) {
      a.setValue(1)
      return
    }
    const anim = Animated.timing(a, {
      toValue: 1,
      duration: 360,
      delay,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    })
    anim.start()
    return () => anim.stop()
  }, [a, delay, reduced])
  return (
    <Animated.View
      style={[
        style,
        {
          opacity: a,
          transform: [{ translateY: a.interpolate({ inputRange: [0, 1], outputRange: [18, 0] }) }],
        },
      ]}
    >
      {children}
    </Animated.View>
  )
}

// Both directions trace the exact two approved subpaths. Only the surrounding
// constellation rotates. The wordmark's period lands after the strokes meet.
const line = Animated.createAnimatedComponent(Path)
const Stroke = line
const stars = Array.from({ length: 14 }, (_, i) => ({
  x: Math.cos((i * Math.PI) / 7) * (87 + (i % 3) * 13),
  y: Math.sin((i * Math.PI) / 7) * (78 + (i % 4) * 10),
  size: i % 3 === 0 ? 6 : 3,
}))
export function Emblem({
  success = false,
  quick = false,
  replay,
  small = false,
}: {
  success?: boolean
  quick?: boolean
  replay: string
  small?: boolean
}) {
  const c = useContext(Colors),
    reduced = useContext(Reduced),
    haptics = useContext(Haptics)
  const [count, play] = useState(0)
  const [draw, bloom, word, dot, spin] = useRef(
    Array.from({ length: 5 }, () => new Animated.Value(0))
  ).current
  useEffect(() => {
    const values = [draw, bloom, word, dot, spin]
    values.forEach((a) => a.setValue(reduced ? 1 : 0))
    if (reduced) return
    const a = Animated.parallel([
      Animated.timing(draw, {
        toValue: 1,
        duration: quick ? 300 : 760,
        easing: Easing.bezier(0.6, 0.02, 0.15, 1),
        useNativeDriver: false,
      }),
      Animated.timing(bloom, {
        toValue: 1,
        delay: quick ? 115 : 340,
        duration: quick ? 355 : 850,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      ...(!success
        ? [
            Animated.spring(word, {
              toValue: 1,
              delay: 410,
              speed: 15,
              bounciness: 6,
              useNativeDriver: true,
            }),
            Animated.spring(dot, {
              toValue: 1,
              delay: 740,
              speed: 17,
              bounciness: 14,
              useNativeDriver: true,
            }),
          ]
        : []),
      Animated.timing(spin, {
        toValue: 0.15,
        duration: quick ? 1600 : 4200,
        isInteraction: false,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }),
    ])
    a.start()
    const tick = setTimeout(
      () => {
        if (haptics && (count || success)) tap(true)
      },
      quick ? 240 : 650
    )
    return () => {
      clearTimeout(tick)
      a.stop()
    }
  }, [draw, bloom, word, dot, spin, count, reduced, haptics, success, quick])
  const brand = c.background === themes.dark.background ? c.accent : c.text
  const size = small ? (success ? 88 : 168) : 222
  return (
    <Touch label={replay} onPress={() => play((x) => x + 1)}>
      <View style={{ height: size, width: size, alignItems: 'center', justifyContent: 'center' }}>
        <Animated.View
          style={{
            position: 'absolute',
            transform: [
              { rotate: spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] }) },
            ],
          }}
        >
          <Svg width={size} height={size} viewBox="0 0 220 220">
            {[84, 104].map((r, i) => (
              <Circle
                key={r}
                cx={110}
                cy={110}
                r={r}
                stroke={c.accent}
                strokeOpacity={i ? 0.14 : 0.24}
                strokeWidth={1}
                strokeDasharray={i ? '2 8' : undefined}
                fill="none"
              />
            ))}
            <Circle cx="110" cy="26" r="3" fill={c.accent} />
            <Circle cx="47" cy="165.5" r="2.5" fill={c.accent} />
            <Path d="M204 58q0 8 8 8-8 0-8 8 0-8-8-8 8 0 8-8Z" fill={c.accent} />
            <Path d="M19 149q0 5 5 5-5 0-5 5 0-5-5-5 5 0 5-5Z" fill={c.accent} />
          </Svg>
        </Animated.View>
        <Svg width={size * 0.64} height={size * 0.64} viewBox="0 0 100 100">
          {[-1, 1].map((sign) => (
            <Stroke
              key={sign}
              d={symbol}
              fill="none"
              stroke={brand}
              strokeWidth={8}
              strokeLinecap="round"
              strokeDasharray={[74, 74]}
              strokeDashoffset={draw.interpolate({ inputRange: [0, 1], outputRange: [sign * 74, 0] })}
            />
          ))}
        </Svg>
        {stars.map(({ x, y, size: d }, i) => (
          <Animated.View
            key={i}
            style={{
              position: 'absolute',
              width: d,
              height: d,
              borderRadius: 4,
              backgroundColor: i % 3 ? c.accent : c.text,
              opacity: bloom.interpolate({ inputRange: [0, 0.25, 1], outputRange: [0, 1, 0] }),
              transform: [
                { translateX: Animated.multiply(bloom, (x * size) / 222) },
                { translateY: Animated.multiply(bloom, (y * size) / 222) },
              ],
            }}
          />
        ))}
      </View>
      {!success && (
        <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: small ? 0 : 10 }}>
          <Animated.Text
            style={{
              fontFamily: font[2],
              fontSize: small ? 40 : 52,
              letterSpacing: -2,
              color: c.text,
              opacity: word,
              transform: [{ translateY: word.interpolate({ inputRange: [0, 1], outputRange: [18, 0] }) }],
            }}
          >
            xavuo
          </Animated.Text>
          <Animated.Text
            style={{
              fontFamily: font[2],
              fontSize: small ? 40 : 52,
              color: c.accent,
              opacity: dot,
              transform: [{ translateY: dot.interpolate({ inputRange: [0, 1], outputRange: [-30, 0] }) }],
            }}
          >
            .
          </Animated.Text>
        </View>
      )}
    </Touch>
  )
}
