import React, { useContext, useEffect, useRef, useState } from 'react'
import {
  Dimensions,
  Keyboard,
  KeyboardAvoidingView,
  LayoutAnimation,
  Platform,
  View,
  type KeyboardEvent,
  type ViewProps,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Reduced } from './motion'

export function KeyboardFrame({ conversation, ...props }: ViewProps & { conversation: boolean }) {
  const { bottom } = useSafeAreaInsets()
  const reduced = useContext(Reduced)
  const fast = conversation && Platform.OS === 'ios'
  const [lift, setLift] = useState(0)
  const current = useRef(0)
  useEffect(() => {
    if (!fast) return
    const overlap = (screenY: number) =>
      screenY > 0 ? Math.max(0, Dimensions.get('window').height - bottom - screenY) : 0
    function apply(value: number, event?: KeyboardEvent) {
      if (current.current === value) return
      current.current = value
      const duration = Math.min(150, event?.duration ?? 0)
      if (!reduced && duration > 0) LayoutAnimation.configureNext({ duration, update: { type: 'easeOut' } })
      setLift(value)
    }
    apply(overlap(Keyboard.metrics()?.screenY ?? 0))
    const move = Keyboard.addListener('keyboardWillChangeFrame', (e) =>
      apply(overlap(e.endCoordinates.screenY), e)
    )
    const hide = Keyboard.addListener('keyboardWillHide', (e) => apply(0, e))
    return () => {
      move.remove()
      hide.remove()
    }
  }, [fast, bottom, reduced])
  if (fast) return <View {...props} style={[props.style, { paddingBottom: lift }]} />
  return <KeyboardAvoidingView {...props} behavior={Platform.OS === 'ios' ? 'padding' : undefined} />
}
