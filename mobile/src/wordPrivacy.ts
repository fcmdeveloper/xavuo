import { useLayoutEffect, useState } from 'react'
import { NativeModules, Platform } from 'react-native'
import type { Tr } from './workspace'

// No recovery material crosses this bridge. Wait for the native capture observer
// before rendering any words, even when recording started before this screen.
export function useWordPrivacy(t: Tr) {
  const [ready, setReady] = useState(Platform.OS !== 'ios')
  const notice = t('stopCapture'),
    warning = t('capturedWord'),
    resume = t('next')
  useLayoutEffect(() => {
    if (Platform.OS !== 'ios') return
    let active = true
    const native = NativeModules.XavuoDevice
    native
      .protectWords(notice, warning, resume)
      .then((ok: boolean) => {
        if (active) setReady(ok)
      })
      .catch(() => {
        if (active) setReady(false)
      })
    return () => {
      active = false
      native.protectWords('', '', '').catch(() => {})
    }
  }, [notice, warning, resume])
  return ready
}
