import React, { useContext, useState, useRef, useEffect } from 'react'
import { View, Animated, type GestureResponderEvent } from 'react-native'
import { Colors, Reduced, Touch } from './motion'
import { Button, T, row } from './ui'
import type { Channel } from './groups'
import type { Tr } from './workspace'

const stride = 62
type Props = {
  channels: Channel[]
  t: Tr
  busy: boolean
  dragging: (active: boolean) => void
  open: (name: string) => void
  save: (names: string[]) => void
}
export function ChannelOrder({ channels, t, busy, dragging, open, save }: Props) {
  const c = useContext(Colors),
    reduced = useContext(Reduced)
  const [draft, update] = useState(() => channels.map((x) => x.name))
  const dirty = draft.some((n, i) => channels[i].name !== n)
  const [held, hold] = useState<string>()
  const start = useRef(0),
    base = useRef(draft),
    offset = useRef(new Animated.Value(0)).current
  useEffect(() => () => dragging(false), [dragging])
  function move(names: string[], from: number, to: number) {
    if (to < 0 || to >= names.length) return
    const next = names.slice()
    next.splice(to, 0, ...next.splice(from, 1))
    update(next)
  }
  function finish(cancel: boolean) {
    if (cancel) update(base.current)
    hold(undefined)
    dragging(false)
    offset.setValue(0)
  }
  return (
    <>
      {channels.length > 1 && (
        <T size={14} color={c.muted}>
          {t('gDrag')}
        </T>
      )}
      <View style={{ height: stride * draft.length }}>
        {channels.map((ch) => {
          const index = draft.indexOf(ch.name)
          const active = held === ch.name
          const pan = {
            onStartShouldSetResponder: () => !busy && !held,
            onResponderGrant: (event: GestureResponderEvent) => {
              start.current = event.nativeEvent.pageY
              base.current = draft
              hold(ch.name)
              dragging(true)
            },
            onResponderTerminationRequest: () => false,
            onResponderTerminate: () => finish(true),
            onResponderMove: (event: GestureResponderEvent) => {
              const from = base.current.indexOf(ch.name)
              const y = Math.max(
                0,
                Math.min(stride * (draft.length - 1), from * stride + event.nativeEvent.pageY - start.current)
              )
              offset.setValue(y - from * stride)
              move(base.current, from, Math.round(y / stride))
            },
            onResponderRelease: () => finish(false),
          }
          return (
            <Animated.View
              key={ch.name}
              style={{
                ...row,
                position: 'absolute',
                left: 0,
                right: 0,
                top: stride * (active ? base.current.indexOf(ch.name) : index),
                height: 54,
                backgroundColor: c.surface,
                borderRadius: 14,
                borderWidth: 1.5,
                borderColor: active ? c.accent : 'transparent',
                zIndex: active ? 2 : 0,
                transform: [{ translateY: active ? offset : 0 }, { scale: active && !reduced ? 1.02 : 1 }],
              }}
            >
              <View style={{ flex: 1 }}>
                <Touch
                  label={ch.name}
                  disabled={busy}
                  onPress={() => open(ch.name)}
                  style={{ ...row, paddingHorizontal: 10 }}
                >
                  <T w={2} style={{ flex: 1 }} limit={1}>
                    # {ch.name}
                  </T>
                  <T size={13} color={c.muted}>
                    {t(ch.mode === 'talk' ? 'gTalk' : 'gNews')}
                  </T>
                </Touch>
              </View>
              {channels.length > 1 && (
                <View
                  {...pan}
                  accessible
                  accessibilityRole="adjustable"
                  accessibilityLabel={ch.name}
                  accessibilityState={{ disabled: busy }}
                  accessibilityValue={{ min: 1, max: draft.length, now: index + 1 }}
                  accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
                  onAccessibilityAction={({ nativeEvent }) => {
                    if (!busy) move(draft, index, index + (nativeEvent.actionName === 'increment' ? 1 : -1))
                  }}
                  style={{ width: 48, height: 50, alignItems: 'center', justifyContent: 'center', gap: 4 }}
                >
                  {[0, 1, 2].map((i) => (
                    <View
                      key={i}
                      style={{
                        height: 2,
                        width: 18,
                        borderRadius: 2,
                        backgroundColor: active ? c.accent : c.muted,
                      }}
                    />
                  ))}
                </View>
              )}
            </Animated.View>
          )
        })}
      </View>
      {dirty && !held && (
        <>
          <Button disabled={busy} label={t('gOrder')} onPress={() => save(draft)} />
          <Touch disabled={busy} label={t('cancel')} onPress={() => update(channels.map((x) => x.name))}>
            <T color={c.accent}>{t('cancel')}</T>
          </Touch>
        </>
      )}
    </>
  )
}
