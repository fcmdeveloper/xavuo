import { useCallback, useRef, useState } from 'react'
import { type FlatList, type NativeSyntheticEvent, type NativeScrollEvent } from 'react-native'

// Keep native scrolling upright so pull-to-refresh always lives at the top.
// Stay at the latest message until the reader scrolls back into history.
export function useTimeline<T>() {
  const list = useRef<FlatList<T>>(null)
  const pinned = useRef(true)
  const [away, setAway] = useState(false)
  const end = useCallback((animated = false) => {
    pinned.current = true
    setAway(false)
    list.current?.scrollToEnd({ animated })
  }, [])
  const anchor = useCallback(() => {
    if (pinned.current) list.current?.scrollToEnd({ animated: false })
  }, [])
  const tracking = useRef(false)
  const scroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentSize, layoutMeasurement, contentOffset } = event.nativeEvent
    const remaining = contentSize.height - layoutMeasurement.height - Math.max(0, contentOffset.y)
    if (!tracking.current && remaining > 90) return
    pinned.current = remaining <= 90
    setAway(!pinned.current)
  }
  return {
    end,
    away,
    props: {
      ref: list,
      onLayout: anchor,
      onContentSizeChange: anchor,
      onScrollBeginDrag: () => {
        tracking.current = true
      },
      onScroll: scroll,
      onScrollEndDrag: (event: NativeSyntheticEvent<NativeScrollEvent>) => {
        scroll(event)
        tracking.current = false
      },
      onMomentumScrollBegin: () => {
        tracking.current = true
      },
      onMomentumScrollEnd: (event: NativeSyntheticEvent<NativeScrollEvent>) => {
        scroll(event)
        tracking.current = false
      },
      scrollEventThrottle: 64,
      maintainVisibleContentPosition: { minIndexForVisible: 0 },
      contentContainerStyle: {
        flexGrow: 1,
        justifyContent: 'flex-end' as const,
        paddingHorizontal: 18,
        paddingVertical: 12,
      },
      keyboardShouldPersistTaps: 'handled' as const,
      keyboardDismissMode: 'on-drag' as const,
      alwaysBounceVertical: true,
    },
  }
}
