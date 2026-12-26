import { recent, pageSize } from './recent'
import { useLayoutEffect, useCallback, useRef, useState, useEffect } from 'react'
import { Keyboard, type FlatList, type NativeSyntheticEvent, type NativeScrollEvent } from 'react-native'

// Keep native scrolling upright so pull-to-refresh always lives at the top.
// Stay at the latest message until the reader scrolls back into history.
export function useTimeline<T extends { hash: string }>(screen: string, history: T[], all = false) {
  const [first, start] = useState<string>()
  const [shown, reveal] = useState<string>()
  const ready = shown === screen
  const { items, older } = all ? { items: history, older: undefined } : recent(history, first)
  const paging = useRef(false)
  const initial = useRef(true)
  const opening = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const show = () => {
    if (!initial.current) return
    initial.current = false
    clearTimeout(opening.current)
    reveal(screen)
  }
  const more = () => {
    if (!older || paging.current || initial.current) return
    pinned.current = false
    setAway(true)
    paging.current = true
    start(older)
  }

  const list = useRef<FlatList<T>>(null)
  const pinned = useRef(true)
  const [away, setAway] = useState(false)
  const tracking = useRef(false)
  const frame = useRef<number | undefined>(undefined)
  const moving = useRef(false)
  const settled = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const anchor = useCallback(() => {
    if (!pinned.current || tracking.current) return
    if (frame.current !== undefined) cancelAnimationFrame(frame.current)
    frame.current = requestAnimationFrame(() => {
      frame.current = undefined
      if (pinned.current && !tracking.current) list.current?.scrollToEnd({ animated: moving.current })
    })
  }, [])
  const end = useCallback(
    (animated = false) => {
      tracking.current = false
      pinned.current = true
      moving.current = animated
      setAway(false)
      anchor()
      clearTimeout(settled.current)
      settled.current = setTimeout(() => {
        moving.current = false
        anchor()
      }, 400)
    },
    [anchor]
  )
  // Reset once per entry. Subsequent messages must respect a reader looking at history.
  useLayoutEffect(() => {
    initial.current = true
    paging.current = false
    reveal(undefined)
    start(undefined)
    end(false)
    return () => clearTimeout(opening.current)
  }, [screen, end])
  useEffect(() => {
    const listener = Keyboard.addListener('keyboardDidShow', anchor)
    return () => {
      listener.remove()
      clearTimeout(settled.current)
      if (frame.current !== undefined) cancelAnimationFrame(frame.current)
    }
  }, [anchor])
  const scroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentSize, layoutMeasurement, contentOffset } = event.nativeEvent
    const remaining = contentSize.height - layoutMeasurement.height - Math.max(0, contentOffset.y)
    if (initial.current && remaining <= 4) show()
    if (tracking.current && contentOffset.y < 160 && remaining > 52) more()
    if (!tracking.current && remaining > 52) return
    pinned.current = remaining <= 52
    setAway(!pinned.current)
  }
  return {
    items,
    ready,
    older,
    more,
    end,
    away,
    props: {
      ref: list,
      onLayout: anchor,
      initialNumToRender: pageSize,
      onContentSizeChange: (_width: number, height: number) => {
        paging.current = false
        anchor()
        if (initial.current && height > 0) {
          clearTimeout(opening.current)
          // Short lists have no scroll event. Give native layout time to settle.
          opening.current = setTimeout(show, 140)
        }
      },
      onScrollBeginDrag: () => {
        moving.current = false
        clearTimeout(settled.current)
        tracking.current = true
        if (!all && !first && items.length) start(items[0].hash)
      },
      onScroll: scroll,
      onScrollEndDrag: (event: NativeSyntheticEvent<NativeScrollEvent>) => {
        scroll(event)
        tracking.current = false
      },
      onMomentumScrollBegin: () => {
        if (!moving.current) tracking.current = true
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
