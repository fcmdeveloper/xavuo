import React, { useContext, useRef, useState } from 'react'
import { View, Keyboard, ScrollView, StyleSheet, Pressable } from 'react-native'
import { Colors, Touch, Icon, Rise } from './motion'
import { T, row } from './ui'
import type { Tr } from './workspace'
import { themes } from './brand'

export type Action = {
  icon?: import('./motion').Glyph
  text: string
  style?: 'cancel' | 'destructive'
  onPress?: () => void
}
type Tone = 'info' | 'warning' | 'danger'
type DialogSpec = {
  id: number
  title: string
  message?: React.ReactNode
  actions: Action[]
  tone: Tone
  onCancel?: () => void
}
type Show = (
  title: string,
  message?: React.ReactNode,
  actions?: Action[],
  tone?: Tone,
  onCancel?: () => void
) => void
export const DialogContext = React.createContext<Show>(() => {})
export function useDialog() {
  const serial = useRef(0)
  const [dialog, set] = useState<DialogSpec>()
  const show: Show = (title, message, actions = [], tone = 'warning', onCancel) => {
    Keyboard.dismiss()
    set({
      id: ++serial.current,
      onCancel,
      title,
      message,
      actions,
      tone: actions.some((a) => a.style === 'destructive') ? 'danger' : tone,
    })
  }
  function dismiss(chosen?: Action) {
    set(undefined)
    if (!chosen || chosen.style === 'cancel') dialog?.onCancel?.()
  }
  return { dialog, show, dismiss }
}
export function toneColor(
  c: typeof themes.dark | typeof themes.light | { background: string; accent: string },
  tone: Tone
) {
  if (tone === 'info') return c.accent
  const dark = c.background === themes.dark.background
  return tone === 'danger' ? (dark ? '#FF9697' : '#AE2636') : dark ? '#FFD183' : '#875209'
}

export function Dialog({
  value,
  dismiss,
  t,
}: {
  value: DialogSpec
  dismiss: (chosen?: Action) => void
  t: Tr
}) {
  const c = useContext(Colors)
  const started = useRef(false)
  const color = toneColor(c, value.tone)
  const actions = value.actions.length ? value.actions : [{ text: t('closeDialog') }]
  function choose(action?: Action) {
    if (started.current) return
    started.current = true
    dismiss(action)
    action?.onPress?.()
  }
  return (
    <View
      accessibilityViewIsModal
      onAccessibilityEscape={() => choose()}
      style={{
        position: 'absolute',
        top: 0,
        bottom: 0,
        left: 0,
        right: 0,
        backgroundColor: '#061016AD',
        justifyContent: 'center',
        alignItems: 'center',
        padding: 20,
      }}
    >
      <Pressable accessible={false} style={StyleSheet.absoluteFill} onPress={() => choose()} />
      <Rise
        style={{
          width: '100%',
          maxWidth: 400,
          maxHeight: '85%',
          backgroundColor: c.background,
          borderRadius: 28,
          padding: 20,
          gap: 14,
        }}
      >
        <View style={row} accessibilityRole="alert" accessibilityLiveRegion="assertive">
          <View
            style={{
              backgroundColor: color + '1C',
              width: 46,
              height: 46,
              borderRadius: 24,
              justifyContent: 'center',
              alignItems: 'center',
            }}
          >
            <Icon name={value.tone === 'info' ? 'info' : 'warning'} color={color} size={26} />
          </View>
          <T w={2} size={20} style={{ flex: 1 }}>
            {value.title}
          </T>
        </View>
        {typeof value.message === 'string' ? (
          <ScrollView style={{ flexShrink: 1 }} alwaysBounceVertical={false}>
            <T size={15}>{value.message}</T>
          </ScrollView>
        ) : (
          value.message
        )}
        {actions.some((a) => a.icon) ? (
          <ScrollView style={{ flexShrink: 1 }} keyboardShouldPersistTaps="handled">
            {actions.map((a, i) => (
              <Touch
                key={i}
                label={a.text}
                onPress={() => choose(a)}
                style={{
                  ...row,
                  justifyContent: a.icon ? 'flex-start' : 'center',
                  paddingHorizontal: 8,
                  paddingVertical: 12,
                  borderTopWidth: i ? 1 : 0,
                  borderColor: c.surface,
                }}
              >
                {a.icon && (
                  <Icon
                    name={a.icon}
                    size={21}
                    color={a.style === 'destructive' ? toneColor(c, 'danger') : c.accent}
                  />
                )}
                <T
                  w={1}
                  style={{ flexShrink: 1 }}
                  color={a.style === 'destructive' ? toneColor(c, 'danger') : a.icon ? c.text : c.muted}
                >
                  {a.text}
                </T>
              </Touch>
            ))}
          </ScrollView>
        ) : (
          <View style={{ gap: 6 }}>
            {actions
              .slice()
              .reverse()
              .map((a, i) => (
                <Touch
                  key={i}
                  label={a.text}
                  onPress={() => choose(a)}
                  style={{
                    paddingVertical: 12,
                    paddingHorizontal: 12,
                    borderRadius: 15,
                    backgroundColor: a.style === 'cancel' ? 'transparent' : color,
                  }}
                >
                  <T
                    w={2}
                    style={{ textAlign: 'center' }}
                    color={a.style === 'cancel' ? c.muted : c.onAccent}
                  >
                    {a.text}
                  </T>
                </Touch>
              ))}
          </View>
        )}
      </Rise>
    </View>
  )
}
