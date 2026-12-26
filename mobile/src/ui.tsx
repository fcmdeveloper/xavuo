import React, { useContext, useEffect, useRef, useState } from 'react'
import {
  View,
  Text,
  Animated,
  TextInput,
  type TextInputProps,
  type TextStyle,
  type ViewStyle,
} from 'react-native'
import Svg, { Path } from 'react-native-svg'
import { symbol } from './brand'
import { Colors, Icon, Touch, Reduced, font, type Glyph } from './motion'
import { endpoints, verifiedHeight, type Realm } from './realms'

export const row: ViewStyle = { flexDirection: 'row', alignItems: 'center', gap: 12 }
export const spread: ViewStyle = { ...row, justifyContent: 'space-between' }
export const center: ViewStyle = {
  flexGrow: 1,
  justifyContent: 'center',
  alignItems: 'center',
  paddingVertical: 20,
}
export function UnreadBadge({ count }: { count: number }) {
  const c = useContext(Colors)
  return (
    <View
      style={{
        backgroundColor: c.accent,
        borderRadius: 16,
        minWidth: 20,
        paddingHorizontal: 5,
        paddingVertical: 2,
        alignItems: 'center',
      }}
    >
      <T size={12} w={2} color={c.onAccent}>
        {count > 99 ? '99+' : count}
      </T>
    </View>
  )
}
export function T({
  children,
  size = 16,
  w = 0,
  color,
  style,
  select = false,
  maxFontSizeMultiplier,
  limit,
}: React.PropsWithChildren<{
  size?: number
  w?: number
  color?: string
  style?: TextStyle
  select?: boolean
  maxFontSizeMultiplier?: number
  limit?: number
}>) {
  const c = useContext(Colors)
  return (
    <Text
      selectable={select}
      maxFontSizeMultiplier={maxFontSizeMultiplier}
      numberOfLines={limit}
      style={[
        {
          color: color ?? c.text,
          fontFamily: font[w],
          fontSize: size,
          lineHeight: Math.ceil(size * 1.38),
          letterSpacing: size >= 24 ? -0.65 : 0,
        },
        style,
      ]}
    >
      {children}
    </Text>
  )
}
export function Button({
  label,
  icon,
  onPress,
  alt,
  destructive,
  disabled,
}: {
  label: string
  icon?: Glyph
  onPress: () => void
  alt?: boolean
  destructive?: boolean
  disabled?: boolean
}) {
  const c = useContext(Colors)
  const accent = destructive ? '#AE2636' : c.accent
  const fg = alt ? accent : destructive ? '#FFFFFF' : c.onAccent
  return (
    <Touch
      label={label}
      onPress={onPress}
      disabled={disabled}
      style={{
        ...row,
        minHeight: 56,
        paddingHorizontal: 16,
        paddingVertical: 12,
        borderRadius: 12,
        backgroundColor: alt ? 'transparent' : accent,
        borderWidth: 1.4,
        borderColor: accent,
      }}
    >
      {alt && icon && <Icon name={icon} color={fg} />}
      <T w={2} color={fg} style={{ flexShrink: 1, textAlign: 'center' }}>
        {label}
      </T>
      {!alt && icon && <Icon name={icon} color={fg} />}
    </Touch>
  )
}
export const UserActivity = React.createContext<() => void>(() => {})
// Keep the total inset constant when the focus border grows.
export function ActivityInput({
  insetX = 17,
  insetY = 17,
  ...props
}: TextInputProps & { insetX?: number; insetY?: number }) {
  const touch = useContext(UserActivity)
  const c = useContext(Colors)
  const [focused, setFocused] = useState(false)
  const width = focused ? 2 : 1
  return (
    <TextInput
      {...props}
      accessibilityLabel={props.accessibilityLabel ?? props.placeholder}
      underlineColorAndroid="transparent"
      placeholderTextColor={c.muted}
      selectionColor={c.accent}
      onFocus={(event) => {
        setFocused(true)
        props.onFocus?.(event)
      }}
      onBlur={(event) => {
        setFocused(false)
        props.onBlur?.(event)
      }}
      onChangeText={(value) => {
        touch()
        props.onChangeText?.(value)
      }}
      style={[
        { backgroundColor: c.background, borderRadius: 12 },
        props.style,
        {
          borderWidth: width,
          borderColor: focused ? c.accent : c.muted,
          paddingHorizontal: insetX - width,
          paddingVertical: insetY - width,
        },
      ]}
    />
  )
}
export function Input(props: TextInputProps) {
  const c = useContext(Colors)
  return (
    <ActivityInput
      {...props}
      autoCorrect={false}
      autoCapitalize="none"
      spellCheck={false}
      autoComplete="off"
      importantForAutofill="noExcludeDescendants"
      style={{
        fontFamily: font[0],
        color: c.text,
        fontSize: 16,
        minHeight: props.multiline ? 120 : 56,
        textAlignVertical: props.multiline ? 'top' : 'center',
      }}
    />
  )
}
export function Mark({ width = 40 }: { width?: number }) {
  const c = useContext(Colors)
  return (
    <Svg width={width} height={width} viewBox="0 0 100 100">
      <Path d={symbol} fill="none" stroke={c.accent} strokeWidth={8} strokeLinecap="round" />
    </Svg>
  )
}
export function useNetwork(network?: Realm) {
  const [state, set] = useState({ seq: 0, host: '' })
  const [run, refresh] = useState(0)
  useEffect(() => {
    if (!network) return
    const expected = network,
      nodes = endpoints(network)
    let closed = false,
      ws: WebSocket | undefined,
      timer: ReturnType<typeof setTimeout>
    set({ seq: 0, host: '' })
    function tryNode(i: number) {
      const endpoint = nodes[i]
      if (!endpoint) {
        set({ seq: -1, host: '' })
        return
      }
      let done = false
      const socket = new WebSocket(endpoint)
      ws = socket
      function finish(seq = 0) {
        if (done || closed) return
        done = true
        clearTimeout(timer)
        socket.close()
        if (seq) set({ seq, host: endpoint.split('/')[2].split(':')[0] })
        else tryNode(i + 1)
      }
      timer = setTimeout(() => finish(), 9000)
      socket.onopen = () => {
        if (!closed && !done) socket.send(JSON.stringify({ command: 'server_info', id: 1 }))
      }
      socket.onerror = socket.onclose = () => finish()
      socket.onmessage = (e) => {
        try {
          finish(verifiedHeight(e.data, expected))
        } catch {
          finish()
        }
      }
    }
    tryNode(0)
    const repeat = setInterval(() => refresh((x) => x + 1), 60000)
    return () => {
      closed = true
      clearTimeout(timer)
      clearInterval(repeat)
      ws?.close()
    }
  }, [run, network])
  return { ...state, refresh: () => refresh((x) => x + 1) }
}

export function PinDots({ n, error }: { n: number; error: boolean }) {
  const c = useContext(Colors),
    reduce = useContext(Reduced)
  const shake = useRef(new Animated.Value(0)).current
  useEffect(() => {
    if (!error || reduce) return
    const a = Animated.sequence(
      [-7, 6, -4, 3, 0].map((toValue) =>
        Animated.timing(shake, { toValue, duration: 55, useNativeDriver: true })
      )
    )
    a.start()
    return () => a.stop()
  }, [error, reduce, shake])
  return (
    <Animated.View style={{ ...row, marginVertical: 24, transform: [{ translateX: shake }] }}>
      {Array.from({ length: 6 }, (_, i) => (
        <View
          key={i}
          style={{
            width: 15,
            height: 15,
            borderRadius: 9,
            borderColor: c.accent,
            borderWidth: 1.6,
            backgroundColor: i < n ? c.accent : 'transparent',
          }}
        />
      ))}
    </Animated.View>
  )
}
