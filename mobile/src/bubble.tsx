import React, { useContext, useEffect, useRef } from 'react'
import { Animated, View, Easing, Pressable } from 'react-native'
import { Colors, Reduced, Icon } from './motion'
import { toneColor } from './dialog'
import { Avatar } from './avatar'
import { T, row } from './ui'
import type { Tr } from './workspace'
import type { ThreadEntry } from './social'
import type { Pending, Trouble } from './core'

export function Pulse({ active }: { active: boolean }) {
  const c = useContext(Colors),
    reduce = useContext(Reduced)
  const glow = useRef(new Animated.Value(0)).current
  useEffect(() => {
    glow.setValue(0)
    if (reduce || !active) return
    const anim = Animated.loop(
      Animated.timing(glow, {
        toValue: 1,
        duration: 1700,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
        isInteraction: false,
      })
    )
    anim.start()
    return () => anim.stop()
  }, [active, reduce, glow])
  return (
    <View style={{ width: 14, height: 14, alignItems: 'center', justifyContent: 'center' }}>
      {active && !reduce && (
        <Animated.View
          style={{
            position: 'absolute',
            width: 8,
            height: 8,
            borderRadius: 4,
            backgroundColor: c.accent,
            opacity: glow.interpolate({ inputRange: [0, 1], outputRange: [0.52, 0] }),
            transform: [{ scale: glow.interpolate({ inputRange: [0, 1], outputRange: [1, 2.3] }) }],
          }}
        />
      )}
      <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: active ? c.accent : c.muted }} />
    </View>
  )
}

export type Entry = ThreadEntry | Pending | Trouble
// No synthetic hash, edit menu or transaction actions before signing.
type QueueLabel = 'encrypting' | 'inQueue' | 'queuePaused' | 'queueUnsaved'
type Preparing = { preparing: true; label: QueueLabel; text: string; event?: never }
export function PreparingBubble({
  text,
  t,
  group = false,
  label = 'encrypting',
}: {
  text: string
  t: Tr
  group?: boolean
  label?: QueueLabel
}) {
  return (
    <View accessibilityLiveRegion="polite">
      <Bubble
        item={{ preparing: true, text, label }}
        read={false}
        concealed={false}
        caption={group ? t('gYou') : undefined}
        account=""
        t={t}
        sending={false}
        animate
      />
    </View>
  )
}
export function Bubble({
  item,
  read,
  concealed,
  menu,
  invoice,
  caption,
  account,
  t,
  sending,
  inspect,
  animate,
}: {
  item: Entry | Preparing
  read: boolean
  concealed: boolean
  invoice?: { label: string; action: string; open: () => void }
  menu?: (inspect?: (item: ThreadEntry) => void) => void
  caption?: string
  account: string
  t: Tr
  sending: boolean
  inspect?: (entry: ThreadEntry) => void
  animate: boolean
}) {
  const c = useContext(Colors),
    reduce = useContext(Reduced)
  const own = 'preparing' in item || item.to !== account
  const fg = own ? c.onAccent : c.text
  const valid = 'ledger' in item
  const trouble = 'state' in item
  const arrival = useRef(new Animated.Value(reduce || !animate ? 1 : 0)).current
  const stamp = useRef(new Animated.Value(1)).current
  const wasPending = useRef(!valid)
  useEffect(() => {
    if (reduce) {
      arrival.setValue(1)
      return
    }
    const move = Animated.spring(arrival, {
      toValue: 1,
      damping: 17,
      stiffness: 170,
      mass: 0.8,
      useNativeDriver: true,
      isInteraction: false,
    })
    move.start()
    return () => move.stop()
  }, [arrival, reduce])
  useEffect(() => {
    if (!valid || !wasPending.current || reduce) return
    wasPending.current = false
    stamp.setValue(0.3)
    const anim = Animated.spring(stamp, {
      toValue: 1,
      damping: 9,
      stiffness: 240,
      useNativeDriver: true,
      isInteraction: false,
    })
    anim.start()
    return () => {
      anim.stop()
      stamp.setValue(1)
    }
  }, [stamp, valid, reduce])
  const time = valid && item.date ? new Date((item.date + 946684800) * 1000) : null
  const hhmm = time
    ? [time.getHours(), time.getMinutes()].map((n) => String(n).padStart(2, '0')).join(':') + ' · '
    : ''
  const double = valid && read && !caption
  const label = valid
    ? hhmm +
      t(read && !caption ? (own ? 'readByPeer' : 'readSent') : 'valid') +
      (caption ? '' : ' #' + item.ledger)
    : trouble
      ? t(item.state)
      : t('preparing' in item ? item.label : sending ? 'sending' : 'pending')
  return (
    <Animated.View
      style={{
        alignSelf: own ? 'flex-end' : 'flex-start',
        maxWidth: '90%',
        marginVertical: 5,
        paddingHorizontal: 15,
        paddingVertical: 11,
        borderRadius: 20,
        borderBottomLeftRadius: own ? 20 : 5,
        borderBottomRightRadius: own ? 5 : 20,
        backgroundColor: 'state' in item ? toneColor(c, 'danger') : own ? c.accent : c.surface,
        gap: 6,
        opacity: arrival.interpolate({ inputRange: [0, 1], outputRange: [0, 1], extrapolate: 'clamp' }),
        transform: [
          { translateX: arrival.interpolate({ inputRange: [0, 1], outputRange: [own ? 22 : -22, 0] }) },
          { translateY: arrival.interpolate({ inputRange: [0, 1], outputRange: [12, 0] }) },
          { scale: arrival.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1] }) },
        ],
      }}
    >
      <Pressable
        disabled={!menu && !invoice}
        accessibilityRole={invoice && !concealed ? 'button' : undefined}
        onPress={invoice && !concealed ? invoice.open : undefined}
        accessibilityHint={menu ? t('messageActions') : undefined}
        accessibilityActions={menu ? [{ name: 'longpress', label: t('messageActions') }] : undefined}
        onAccessibilityAction={(e) => {
          if (e.nativeEvent.actionName === 'longpress') menu?.(inspect)
        }}
        onLongPress={() => menu?.(inspect)}
        delayLongPress={350}
        hitSlop={9}
        style={{ gap: 6 }}
      >
        {caption && (
          <T color={fg} w={2} size={13} limit={1}>
            {caption}
          </T>
        )}
        {concealed ? (
          <View style={row}>
            <Icon name="archive" color={fg} size={17} />
            <T size={14} color={fg}>
              {t('messageHidden')}
            </T>
          </View>
        ) : (
          <>
            {item.event?.kind === 'space' && item.event.action === 'post' && (
              <T select={!menu} color={fg}>
                {item.event.body}
              </T>
            )}
            {(item.event?.kind === 'invoice' || item.event?.kind === 'payment') && (
              <View style={{ gap: 8, paddingVertical: 5, minWidth: 174 }}>
                <View style={{ ...row, gap: 8 }}>
                  <Icon name="invoice" color={fg} size={20} />
                  <T size={14} w={1} color={fg}>
                    {t(item.event.kind === 'invoice' ? 'billTitle' : own ? 'directSent' : 'directReceived')}
                  </T>
                </View>
                <T size={23} w={2} color={fg}>
                  {item.event.value} {item.event.unit}
                </T>
                {!!item.event.note && (
                  <T color={fg} size={15} limit={2}>
                    {item.event.note}
                  </T>
                )}
                {invoice && (
                  <>
                    <T color={fg} w={1} size={14}>
                      {invoice.label}
                    </T>
                    <View
                      style={{
                        ...row,
                        justifyContent: 'space-between',
                        paddingTop: 9,
                        borderTopWidth: 1,
                        borderColor: fg + '40',
                      }}
                    >
                      <T color={fg} w={2} size={14}>
                        {invoice.action}
                      </T>
                      <Icon name="go" color={fg} size={16} />
                    </View>
                  </>
                )}
              </View>
            )}
            {valid && item.event?.kind === 'fragment' && (
              <T color={fg}>
                {t('partsPending')} · {item.parts?.hashes.length} / {item.event.total}
              </T>
            )}
            {item.event?.kind === 'request' && (
              <T color={fg} w={2}>
                {t('requestEvent')}
              </T>
            )}
            {item.event?.kind === 'profile' && (
              <View style={row}>
                <Avatar
                  nft={item.event.value.nft}
                  account={own ? account : valid ? item.from : undefined}
                  index={item.event.value.avatar}
                  size={42}
                />
                <View style={{ flexShrink: 1 }}>
                  <T color={fg} size={12}>
                    {t('profileEvent')}
                  </T>
                  <T color={fg} w={2}>
                    {item.event.value.name}
                  </T>
                  {!!item.event.value.bio && (
                    <T color={fg} size={13}>
                      {item.event.value.bio}
                    </T>
                  )}
                </View>
              </View>
            )}
            {item.event?.kind === 'edit' && (
              <T color={fg}>
                {t('edited')} · {item.event.text}
              </T>
            )}
            {!!item.text && (
              <T select={!menu} color={fg}>
                {item.text}
              </T>
            )}
            {item.event?.kind === 'read' && <T color={fg}>{t(trouble ? 'readFailed' : 'readPending')}</T>}
          </>
        )}
        <View style={{ ...row, gap: 5, alignSelf: own ? 'flex-end' : 'flex-start' }}>
          {!concealed &&
            valid &&
            inspect &&
            !item.event &&
            !item.parts &&
            (own || item.versions || item.conflicts) && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t(own ? 'editMessage' : 'revisions')}
                hitSlop={10}
                onPress={() => inspect(item)}
                style={{ ...row, gap: 4 }}
              >
                {item.conflicts ? (
                  <T size={12} w={2} color={fg}>
                    !
                  </T>
                ) : null}
                {item.versions ? (
                  <T size={12} w={2} color={fg}>
                    {t('edited')}
                  </T>
                ) : null}
                <Icon name="more" color={fg} size={18} />
              </Pressable>
            )}
          <Animated.View style={{ transform: [{ scale: stamp }] }}>
            <Icon
              name={double ? 'doubleCheck' : valid ? 'check' : trouble ? 'close' : 'time'}
              size={double ? 19 : 15}
              color={fg}
            />
          </Animated.View>
          <T size={12} color={fg} w={1} style={{ flexShrink: 1 }}>
            {label}
          </T>
        </View>
      </Pressable>
    </Animated.View>
  )
}
