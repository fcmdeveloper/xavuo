import React, { useState, useCallback, useRef, useEffect } from 'react'
import {
  AppState,
  BackHandler,
  StatusBar,
  Linking,
  ScrollView,
  RefreshControl,
  Switch,
  View,
  useColorScheme,
  useWindowDimensions,
} from 'react-native'
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context'
import { Colors, Haptics, Reduced, Touch, Emblem, Rise, Icon, useReduced } from './src/motion'
import { themes } from './src/brand'
import { strings, languages, type Key } from './src/i18n'
import { DialogContext, Dialog, useDialog, toneColor } from './src/dialog'
import { ChatStyleProvider, ChatStyles } from './src/chatStyle'
import { KeyboardFrame } from './src/keyboardFrame'
import { inactivity, delays, delayFor } from './src/inactivity'
import { UserActivity, Button, T, Input, PinDots, Mark, center, row, spread, useNetwork } from './src/ui'
import { generate, identify, type Profile, type Session, type Words } from './src/core'
import { unlockGate } from './src/autoUnlock'
import { ContactCode } from './src/contactCode'
import { Balance } from './src/balance'
import { incomingInvitations } from './src/groups'
import { markRead } from './src/unread'
import {
  allowDeviceAccess,
  requireAppLock,
  readDeviceAccess,
  hasBio,
  configureBio,
  unlockBio,
  alertTone,
  badge,
  requestBadge,
  demoAlert,
  watchActivity,
  hasProfile,
  entropy,
  unlock,
  persist,
  tap,
  preferences,
} from './src/device'
import { Editor, List, Tabs, type Tab } from './src/workspace'
import { Avatar, ProfileEditor } from './src/avatar'
import type { Destination } from './src/inbox'
import { VaultShelf, VaultRoom, type Room } from './src/vaultRoom'
import { Community, SpaceShelf, type Target } from './src/community'
import { Chat } from './src/chat'
import { watch, type InboxState } from './src/watch'
import { funded, fund, sync, type Active } from './src/transport'
import { BackupFields, readyWords } from './src/backup'

type Page =
  | 'start'
  | 'welcome'
  | 'intro'
  | 'seed'
  | 'pass'
  | 'verify'
  | 'restore'
  | 'preview'
  | 'pin'
  | 'disableLock'
  | 'locked'
  | 'success'
  | 'home'
  | 'chat'
  | 'circle'
  | 'vault'
  | 'editor'
  | 'profile'
  | 'settings'
  | 'network'
  | 'fault'
const initial = { mnemonic: '', passphrase: '' }
const modes = ['dark', 'light', 'system'] as const

export default function App() {
  return (
    <SafeAreaProvider>
      <Client />
    </SafeAreaProvider>
  )
}
function Client() {
  const { dialog, show: showDialog, dismiss } = useDialog()
  const [openAccess, setOpenAccess] = useState(false)
  const accessChange = useRef(Promise.resolve())
  const [page, go] = useState<Page>('start'),
    [language, lang] = useState(0),
    [mode, theme] = useState(0)
  const t = (key: Key) => strings[key][language]
  const system = useColorScheme(),
    small = useWindowDimensions().height < 760
  const palette = themes[mode === 2 ? (system === 'light' ? 'light' : 'dark') : mode === 1 ? 'light' : 'dark']
  const c = { ...palette, muted: palette === themes.light ? '#53647B' : palette.muted }
  const [motion, mute] = useState(false),
    [haptic, vibrate] = useState(true),
    osReduced = useReduced()
  const reduced = motion || osReduced !== false
  const [tab, select] = useState<Tab>('messages'),
    [idx, edit] = useState(-1)
  const [profile, setProfile] = useState<Profile>(),
    [pending, preview] = useState<Profile>()
  const latest = useRef<Profile | undefined>(undefined)
  const [configuring, configureSpace] = useState(false)
  const [pulling, setPulling] = useState(false)
  useEffect(() => {
    if (page !== 'profile') setPulling(false)
  }, [page])
  const [walletRefresh, refreshWallet] = useState(0)
  const [space, enterSpace] = useState<Target>('new')
  const [room, enterRoom] = useState<Room>({ kind: 'new' })
  const vaultBack = useRef(() => {})
  const drain = useRef<(() => Promise<void>) | undefined>(undefined)
  const locking = useRef(false)
  const [shield, hide] = useState(false)
  const [saveWarning, warnSave] = useState(false)
  const [destination, chooseChat] = useState<Destination>({})
  const [inbox, showInbox] = useState<InboxState>('checking')
  const [biometric, setBio] = useState(false)
  const [gate] = useState(unlockGate)
  const [foreground, setForeground] = useState(AppState.currentState === 'active')
  const [reveal, setReveal] = useState(false)
  const [autoPrompt, setAutoPrompt] = useState(false)
  const reading = useRef<string | undefined>(undefined)
  const [visibleChat, viewChat] = useState<string>()
  const visible = useCallback((address?: string) => {
    reading.current = address
    viewChat(address)
  }, [])
  const unread = profile?.unread?.length ?? 0
  const offers = React.useMemo(
    () => (profile ? incomingInvitations(profile) : []),
    [profile?.account, profile?.letters, profile?.peers, profile?.blocked]
  )
  // A ledger refresh may replace the entire letter array without changing any invitation.
  const offerIds = offers.join(',')
  const previous = useRef<{ account: string; count: number; offers: string[] } | undefined>(undefined)
  const [refreshProblem, setRefreshProblem] = useState(false)
  useEffect(() => {
    if (!profile) {
      previous.current = undefined
      return
    }
    const last = previous.current
    const announce =
      last?.account === profile.account &&
      (unread > last.count || offers.some((hash) => !last.offers.includes(hash))) &&
      AppState.currentState === 'active'
    if (announce) {
      if (profile.alerts?.sound) alertTone()
      if (haptic) tap(true)
    }
    previous.current = { account: profile.account, count: unread, offers }
    if (profile.alerts?.badge) {
      const label = [
        unread && t('unread') + ' · ' + unread,
        offers.length && t('gInvited') + ' · ' + offers.length,
      ]
        .filter(Boolean)
        .join('  ')
      badge(unread + offers.length, label, announce)
    }
  }, [unread, offerIds, profile?.account, profile?.alerts?.badge, language])
  useEffect(() => {
    if (!profile) return
    let alive = true
    watchActivity(profile, t('activityLabel'), offers.length)
      .then(() => {
        if (alive) setRefreshProblem(!!profile.alerts?.background && !profile.coverage?.high)
      })
      .catch(() => {
        if (alive) setRefreshProblem(true)
      })
    return () => {
      alive = false
    }
  }, [
    profile?.account,
    profile?.alerts?.background,
    profile?.alerts?.badge,
    profile?.alerts?.sound,
    profile?.alerts?.background ? profile?.coverage?.high : 0,
    unread,
    offers.length,
    language,
  ])
  const writes = useRef(Promise.resolve())
  const revision = useRef(0)
  function adopt(next?: Profile) {
    latest.current = next
    setProfile(next)
  }
  // A manual operation supersedes a stale history read. Finish any native
  // atomic write already in progress before writing another snapshot.
  async function store(next: Profile, session: Session, active: Active) {
    const save = writes.current.then(async () => {
      if (!active() || key.current !== session) throw Error()
      if (reading.current && AppState.currentState === 'active') next = markRead(next, reading.current)
      if (!(await persist(next, session, active))) throw Error('Storage')
      if (!active() || key.current !== session) throw Error()
      adopt(next)
    })
    writes.current = save.catch(() => {})
    return save
  }
  const [words, backup] = useState<Words>(initial),
    [step, advance] = useState(0)
  const [digits, input] = useState(''),
    [first, confirm] = useState(''),
    [error, fail] = useState<Key>(),
    [busy, working] = useState(false)
  const [created, createdNow] = useState(false)
  const [returnPage, origin] = useState<Page>('welcome')
  const [challenge, choose] = useState([0, 1, 0])
  const epoch = useRef(0),
    key = useRef<Session | undefined>(undefined),
    attempts = useRef(0),
    wait = useRef(0)
  const net = useNetwork()
  const [loaded, loadedPrefs] = useState(false)
  useEffect(() => {
    preferences()
      .then((value) => {
        if (/^[012][012][01][01]$/.test(value)) {
          lang(Number(value[0]))
          theme(Number(value[1]))
          mute(value[2] === '1')
          vibrate(value[3] === '1')
        }
      })
      .catch(() => {})
      .finally(() => loadedPrefs(true))
  }, [])
  useEffect(() => {
    if (loaded)
      preferences([language, mode, Number(motion), Number(haptic)].join('')).catch(() => fail('storage'))
  }, [language, mode, motion, haptic, loaded])

  function wipe() {
    input('')
    confirm('')
    backup(initial)
    preview(undefined)
    fail(undefined)
    advance(0)
  }
  function lockNow() {
    gate.stop()
    lock()
  }
  function lock() {
    if (locking.current) return
    const flush = drain.current
    if (!flush) {
      finishLock()
      return
    }
    locking.current = true
    hide(true)
    const timeout = setTimeout(() => {
      if (locking.current) {
        warnSave(true)
        finishLock()
      }
    }, 2000)
    const lockedSession = key.current
    flush()
      .catch(() => warnSave(true))
      .finally(() => {
        clearTimeout(timeout)
        if (locking.current && key.current === lockedSession) finishLock()
      })
  }
  function finishLock() {
    dismiss()
    setOpenAccess(false)
    locking.current = false
    drain.current = undefined
    vaultBack.current = () => {}
    configureSpace(false)
    setPulling(false)
    hide(false)
    enterSpace('new')
    enterRoom({ kind: 'new' })
    const current = ++epoch.current
    key.current?.key.fill(0)
    key.current = undefined
    visible()
    setBio(false)
    setAutoPrompt(false)
    setReveal(false)
    adopt(undefined)
    chooseChat({})
    wipe()
    working(false)
    go('start')
    select('messages')
    Promise.all([hasProfile(), hasBio().catch(() => false)])
      .then(([exists, enabled]) => {
        if (current !== epoch.current) return
        setBio(enabled)
        setAutoPrompt(exists && gate.pending())
        go(exists ? 'locked' : 'welcome')
      })
      .catch(() => {
        if (current === epoch.current) go('fault')
      })
  }
  useEffect(() => {
    lock()
    setForeground(AppState.currentState === 'active')
    const sub = AppState.addEventListener('change', (state) => {
      setForeground(state === 'active')
      if (state === 'background') {
        gate.background()
        lock()
      }
    })
    return () => {
      sub.remove()
      epoch.current++
      key.current?.key.fill(0)
    }
  }, [])
  const countdown = useRef<ReturnType<typeof inactivity> | undefined>(undefined)
  const activity = useCallback(() => countdown.current?.touch(), [])
  const delay = openAccess ? 0 : profile ? delayFor(profile.idleMinutes) : 5
  useEffect(() => {
    if (!profile && !words.mnemonic && !pending) return
    const timer = inactivity(delay, lockNow)
    countdown.current = timer
    return () => {
      timer.stop()
      countdown.current = undefined
    }
  }, [profile?.account, !!words.mnemonic, !!pending, delay])
  const [showDelay, toggleDelay] = useState(false)
  useEffect(() => {
    if (page !== 'settings') toggleDelay(false)
  }, [page])
  // The system biometric sheet can still obscure the scene after authentication.
  // Mount the unlock animation only once the app is visible; time it from that render.
  useEffect(() => {
    if (page !== 'success' || !foreground) {
      setReveal(false)
      return
    }
    const timer = setTimeout(
      () => {
        if (AppState.currentState === 'active') setReveal(true)
      },
      reduced ? 0 : 220
    )
    return () => clearTimeout(timer)
  }, [page, foreground, reduced])
  useEffect(() => {
    if (page !== 'success' || !foreground || !reveal) return
    const timer = setTimeout(() => go('home'), reduced ? 450 : 1550)
    return () => clearTimeout(timer)
  }, [page, foreground, reveal, reduced])
  function back() {
    if (dialog) {
      dismiss()
      return
    }
    if (busy) return
    if (page === 'disableLock') {
      wipe()
      go('settings')
      return
    }
    setPulling(false)
    fail(undefined)
    if (page === 'circle' && configuring) {
      configureSpace(false)
      return
    }
    if (page === 'vault') {
      if (!locking.current) vaultBack.current()
      return
    }
    if (page === 'network' || page === 'settings') {
      go(returnPage)
      return
    }
    if (page === 'editor' || page === 'profile' || page === 'chat' || page === 'circle') {
      go('home')
      return
    }
    if (page === 'pass') {
      go('seed')
      return
    }
    if (page === 'verify') {
      go('pass')
      advance(0)
      return
    }
    if (page === 'pin' && first) {
      input('')
      confirm('')
      return
    }
    if (page === 'preview') {
      go('restore')
      return
    }
    wipe()
    go('welcome')
  }
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (dialog) {
        dismiss()
        return true
      }
      if (['welcome', 'locked', 'start', 'fault', 'home'].includes(page)) return false
      if (page !== 'success') back()
      return true
    })
    return () => sub.remove()
  })
  const running = useRef<number | undefined>(undefined)
  const monitoring =
    !!profile?.keys &&
    (!!profile.peers?.length || !!profile.listening) &&
    !busy &&
    (page === 'chat' || page === 'home' || page === 'circle')
  useEffect(() => {
    const session = key.current,
      account = latest.current?.account
    if (!monitoring || !session || !account) return
    let closed = false
    const enabled = () => !closed && key.current === session
    const stop = watch(
      account,
      enabled,
      async () => {
        const snapshot = latest.current,
          version = revision.current
        const active = () => enabled() && version === revision.current && running.current === undefined
        if (!snapshot || !active()) return 'idle'
        const result = await sync(snapshot, active)
        if (!active() || latest.current !== snapshot) return 'idle'
        const next = result.profile
        const growth = (next.letters?.length ?? 0) - (snapshot.letters?.length ?? 0)
        const changed =
          growth > 0 ||
          snapshot.requests !== next.requests ||
          snapshot.pending !== next.pending ||
          !snapshot.coverage ||
          snapshot.coverage.low !== next.coverage?.low ||
          snapshot.coverage.origin !== next.coverage?.origin ||
          snapshot.coverage.gap !== next.coverage?.gap ||
          result.more
        if (changed) {
          try {
            await store(next, session, active)
          } catch {
            return 'storage'
          }
        } else if (next.coverage?.high !== snapshot.coverage?.high) adopt(next)
        return next.pending ? 'pending' : result.more ? 'again' : 'idle'
      },
      showInbox
    )
    return () => {
      closed = true
      stop()
    }
  }, [monitoring, profile?.account])
  async function job(task: (active: () => boolean) => Promise<void>, message: Key = 'storage') {
    if (busy || running.current === epoch.current) return
    const before = epoch.current
    running.current = before
    revision.current++
    const active = () => before === epoch.current
    working(true)
    fail(undefined)
    try {
      await task(active)
    } catch {
      if (active()) fail(message)
    } finally {
      if (active()) {
        running.current = undefined
        working(false)
      }
    }
  }
  async function refreshMessages(rebuild = false) {
    const session = key.current
    if (!session || !latest.current?.keys || busy) return
    await job(async (active) => {
      let result = await sync(latest.current!, active, false, rebuild ? 'rebuild' : 'latest')
      for (let i = 1; rebuild && active() && result.more && i < 32; i++)
        result = await sync(result.profile, active, false, 'older')
      if (active()) await store(result.profile, session, active)
      if (active() && (result.more || rebuild)) fail(result.more ? 'partial' : 'synced')
    }, 'readFailure')
  }
  const canPull =
    page === 'network' ||
    page === 'profile' ||
    (!!profile?.keys && ((page === 'home' && tab !== 'notes') || page === 'circle' || page === 'chat'))
  const pull = canPull ? (
    <RefreshControl
      refreshing={page === 'network' ? net.seq === 0 : pulling}
      tintColor={c.accent}
      colors={[c.accent]}
      progressBackgroundColor={c.surface}
      accessibilityLabel={t('sync')}
      enabled={!busy || pulling}
      onRefresh={() => {
        if (pulling || busy) return
        if (page === 'network') return net.refresh()
        setPulling(true)
        if (page === 'profile') refreshWallet((x) => x + 1)
        else void refreshMessages().finally(() => setPulling(false))
      }}
    />
  ) : undefined
  function setup(restore = false) {
    job(async (active) => {
      const data = await identify(words)
      if (!active()) return
      preview(data)
      backup(initial)
      go(restore ? 'preview' : 'pin')
    }, 'invalid')
  }
  function digit(n: string) {
    if (busy || digits.length >= 6) return
    if (Date.now() < wait.current) {
      fail('wait')
      return
    }
    fail(undefined)
    const value = digits + n
    input(value)
    if (value.length !== 6) return
    if (page === 'disableLock') {
      const expected = key.current
      if (!expected) return
      job(async (active) => {
        input('')
        const confirmed = await unlock(value).catch(() => {
          if (active() && ++attempts.current >= 3)
            wait.current = Date.now() + Math.min(60000, 1000 * 2 ** (attempts.current - 3))
          throw Error()
        })
        try {
          if (!active() || key.current !== expected || confirmed.session.proof !== expected.proof) return
          const change = allowDeviceAccess(
            confirmed.session,
            () => active() && key.current === expected && AppState.currentState === 'active'
          )
          accessChange.current = change.catch(() => {})
          try {
            await change
          } catch {
            if (active()) {
              fail('storage')
              setBio(await hasBio().catch(() => false))
            }
            return
          }
          if (!active()) return
          attempts.current = 0
          wait.current = 0
          setBio(false)
          setOpenAccess(true)
          wipe()
          go('settings')
        } finally {
          confirmed.session.key.fill(0)
        }
      }, 'error')
      return
    }
    if (page === 'pin' && !first) {
      confirm(value)
      input('')
      return
    }
    if (page === 'pin' && first !== value) {
      input('')
      confirm('')
      fail('mismatch')
      return
    }
    job(
      async (active) => {
        try {
          const next = await unlock(value, page === 'pin' ? pending : undefined)
          if (!active()) {
            next.session.key.fill(0)
            return
          }
          if (page === 'locked') {
            try {
              await requireAppLock(next.session)
            } catch {
              next.session.key.fill(0)
              if (active()) fail('storage')
              return
            }
            if (!active()) {
              next.session.key.fill(0)
              return
            }
          }
          attempts.current = 0
          wait.current = 0
          key.current = next.session
          adopt(next.profile)
          createdNow(page === 'pin')
          wipe()
          go('success')
        } catch {
          if (active()) {
            input('')
            confirm('')
            if (page === 'locked' && ++attempts.current >= 3)
              wait.current = Date.now() + Math.min(60000, 1000 * 2 ** (attempts.current - 3))
          }
          throw Error()
        }
      },
      page === 'pin' ? 'storage' : 'error'
    )
  }
  function settings(next: 'settings' | 'network') {
    origin(page)
    go(next)
  }
  const top = ['welcome', 'locked', 'home'].includes(page)
  const title = (v: Key) => (
    <T size={28} w={2}>
      {t(v)}
    </T>
  )
  const info = (v: Key) => <T color={c.muted}>{t(v)}</T>
  const hint = (v: Key) => (
    <View style={{ ...row, alignSelf: 'center' }}>
      <Icon name="shield" color={c.muted} size={16} />
      <T color={c.muted} size={13} style={{ flexShrink: 1 }}>
        {t(v)}
      </T>
    </View>
  )
  const values = (p: Profile) => (
    <>
      <View style={{ gap: 12, padding: 18, backgroundColor: c.surface, borderRadius: 12 }}>
        <T size={14} color={c.muted}>
          {t('address')}
        </T>
        <T select w={1}>
          {p.account}
        </T>
        <T size={14} color={c.muted}>
          {t('fingerprint')}
        </T>
        <T select size={14} color={c.accent}>
          {p.pin.match(/.{4}/g)?.join(' ')}
        </T>
      </View>
    </>
  )
  const picker = (labels: string[], selected: number, set: (n: number) => void) => (
    <View style={{ ...row, gap: 4, flexWrap: 'wrap' }}>
      {labels.map((label, i) => (
        <Touch
          label={label}
          key={label}
          onPress={() => set(i)}
          selected={i === selected}
          style={{
            borderRadius: 12,
            paddingHorizontal: 12,
            backgroundColor: selected === i ? c.accent : c.surface,
          }}
        >
          <T size={14} w={1} color={selected === i ? c.onAccent : c.text}>
            {label}
          </T>
        </Touch>
      ))}
    </View>
  )
  const password = page === 'locked' || page === 'pin' || page === 'disableLock'
  const ScreenEntry = password || page === 'success' ? View : Rise
  function update(change: (p: Profile) => Profile, done?: () => void) {
    const session = key.current
    if (!session || !latest.current) return
    job(async (active) => {
      await store(change(latest.current!), session, active)
      if (active()) {
        if (haptic) tap(true)
        done?.()
      }
    })
  }
  useEffect(() => {
    if (!visibleChat || !profile || busy || error || markRead(profile, visibleChat) === profile) return
    update((p) => markRead(p, visibleChat))
  }, [visibleChat, busy, unread, error])
  function changeAlerts(setting: 'badge' | 'background', enabled: boolean) {
    const session = key.current
    if (!session) return
    const commit = () => {
      if (key.current !== session) return
      job(async (active) => {
        if (enabled && !(await requestBadge())) {
          if (active()) fail('denied')
          return
        }
        if (!active()) return
        const current = latest.current!
        if (setting === 'background' && enabled && !current.coverage?.high) {
          fail('needSync')
          return
        }
        const alerts = { ...current.alerts, [setting]: enabled }
        if (setting === 'background' && enabled) alerts.badge = true
        if (setting === 'badge' && !enabled) alerts.background = false
        if (!enabled) await watchActivity(undefined, '')
        if (!active()) return
        await store({ ...current, alerts }, session, active)
        if (!alerts.badge) badge(0, '')
      })
    }
    if (setting === 'background' && enabled)
      showDialog(t('backgroundAlerts'), t('backgroundHelp'), [
        { text: t('cancel'), style: 'cancel' },
        { text: t('enableAlerts'), onPress: commit },
      ])
    else commit()
  }
  function testAlert() {
    job(async (active) => {
      if (!(await requestBadge())) {
        if (active()) fail('denied')
        return
      }
      if (!active()) return
      await demoAlert(t('demoLabel'), unread, !!profile?.alerts?.sound)
      if (active()) showDialog(t('demoTitle'), t('demoHelp'))
    }, 'denied')
  }
  function setBiometry(enabled: boolean) {
    const session = key.current
    if (!session || biometric === enabled) return
    job(async (active) => {
      await configureBio(session, enabled, t('biometry'), t('cancel'))
      if (active()) setBio(enabled)
    }, 'bioError')
  }
  function changeLock(enabled: boolean) {
    const session = key.current
    if (!session) return
    if (enabled) {
      job(async (active) => {
        await requireAppLock(session)
        if (active()) {
          setOpenAccess(false)
          showDialog(t('lockedAgain'), t('lockOnHelp'), [], 'info')
        }
      })
    } else {
      showDialog(t('noLock'), t('lockRisk'), [
        { text: t('cancel'), style: 'cancel' },
        {
          text: t('enterCurrent'),
          style: 'destructive',
          onPress: () => {
            if (key.current !== session) return
            wipe()
            go('disableLock')
          },
        },
      ])
    }
  }
  useEffect(() => {
    if (!loaded || busy || AppState.currentState !== 'active') return
    if (!gate.take(foreground, page === 'locked', true, digits.length > 0)) return
    if (biometric) {
      setAutoPrompt(true)
      authenticate()
      return
    }
    job(async (active) => {
      await accessChange.current
      if (!active()) return
      if (AppState.currentState !== 'active') {
        setAutoPrompt(false)
        return
      }
      const next = await readDeviceAccess().finally(() => {
        if (active()) setAutoPrompt(false)
      })
      if (!next) return
      if (!active() || AppState.currentState !== 'active') {
        next.session.key.fill(0)
        return
      }
      key.current = next.session
      setOpenAccess(true)
      adopt(next.profile)
      wipe()
      go('home')
    }, 'storage')
  }, [foreground, page, loaded, busy, biometric, digits, gate])
  function authenticate() {
    gate.stop()
    job(async (active) => {
      const opened = await unlockBio(t('biometry'), t('cancel')).catch((error) => {
        if (active()) setAutoPrompt(false)
        throw error
      })
      if (!active()) {
        opened.session.key.fill(0)
        return
      }
      attempts.current = 0
      wait.current = 0
      key.current = opened.session
      adopt(opened.profile)
      createdNow(false)
      wipe()
      go('success')
    }, 'bioError')
  }
  function lockButton() {
    const session = key.current
    if (!openAccess || !session) {
      lockNow()
      return
    }
    job(async (active) => {
      await requireAppLock(session)
      if (active()) lockNow()
    })
  }
  function helpButton(label: Key, detail: Key) {
    return (
      <Touch
        label={t(label) + ' · ' + t('details')}
        disabled={busy}
        onPress={() => showDialog(t(label), t(detail), [], 'info')}
      >
        <Icon name="info" size={19} color={c.muted} />
      </Touch>
    )
  }
  function section(label: Key, children: React.ReactNode) {
    return (
      <View style={{ gap: 8 }}>
        <T size={14} w={2} color={c.muted} style={{ paddingLeft: 6 }}>
          {t(label)}
        </T>
        <View
          style={{ backgroundColor: c.surface, paddingHorizontal: 16, paddingVertical: 6, borderRadius: 20 }}
        >
          {React.Children.toArray(
            React.isValidElement<{ children: React.ReactNode }>(children) && children.type === React.Fragment
              ? children.props.children
              : children
          ).map((node, i) => (
            <View
              key={i}
              style={{ borderTopWidth: i ? 1 : 0, borderColor: c.background, paddingVertical: 4 }}
            >
              {node}
            </View>
          ))}
        </View>
      </View>
    )
  }
  function preference(
    label: Key,
    enabled: boolean,
    toggle: (v: boolean) => void,
    help?: Key,
    disabled = false
  ) {
    return (
      <View style={{ ...row, gap: 6, minHeight: 50 }}>
        <T style={{ flex: 1 }} size={15} w={1}>
          {t(label)}
        </T>
        {help && helpButton(label, help)}
        <Switch
          accessibilityLabel={t(label)}
          value={enabled}
          disabled={busy || disabled}
          onValueChange={toggle}
          trackColor={{ true: c.accent }}
        />
      </View>
    )
  }
  function screen() {
    switch (page) {
      case 'fault':
        return (
          <>
            {info('storage')}
            <Button label={t('retry')} onPress={lockNow} />
          </>
        )
      case 'start':
        return null
      case 'welcome':
        return (
          <>
            <View style={center}>
              <Emblem replay={t('replay')} small={small} />
              <Rise delay={650}>
                <T size={20} color={c.accent} style={{ marginTop: 8, letterSpacing: -0.4 }}>
                  {t('welcome')}
                </T>
              </Rise>
            </View>
            <Rise delay={580} style={{ gap: 12 }}>
              <Button label={t('create')} icon="go" onPress={() => go('intro')} />
              <Button label={t('restore')} icon="recover" alt onPress={() => go('restore')} />
            </Rise>
            <Rise delay={720} style={{ paddingVertical: 8 }}>
              {hint('lab')}
            </Rise>
          </>
        )
      case 'intro':
        return (
          <>
            <Icon name="shield" color={c.accent} size={52} />
            {title('intro')}
            <T>{t('backup')}</T>
            {info('local')}
            <Button
              label={t('reveal')}
              disabled={busy}
              icon="go"
              onPress={() =>
                job(async (active) => {
                  const w = generate(await entropy()),
                    bits = await entropy()
                  if (active()) {
                    backup(w)
                    choose([bits[0] % 12, 12 + (bits[1] % 12), bits[2] % 12])
                    go('seed')
                  }
                })
              }
            />
          </>
        )
      case 'seed':
      case 'pass':
        return (
          <>
            <T color={c.accent} w={2}>
              {page === 'seed' ? '01 / 03' : '02 / 03'}
            </T>
            {title(page)}
            {info('offline')}
            <View
              style={{
                flexDirection: 'row',
                flexWrap: 'wrap',
                backgroundColor: c.surface,
                padding: 8,
                borderRadius: 12,
              }}
            >
              {(page === 'seed' ? words.mnemonic : words.passphrase).split(' ').map((word, i) => (
                <View key={i} style={{ ...row, gap: 5, width: '33.33%', paddingVertical: 9, paddingLeft: 4 }}>
                  <T size={12} color={c.muted}>
                    {i + 1}
                  </T>
                  <T size={14} w={1} style={{ flexShrink: 1 }}>
                    {word}
                  </T>
                </View>
              ))}
            </View>
            <Button label={t('written')} onPress={() => go(page === 'seed' ? 'pass' : 'verify')} icon="go" />
          </>
        )
      case 'verify': {
        const target = step === 2 ? 'pass' : 'seed'
        const list = (step === 2 ? words.passphrase : words.mnemonic).split(' ')
        const correct = list[challenge[step]]
        const choices = Array.from(new Set([correct, ...list]))
          .slice(0, 4)
          .sort()
        return (
          <>
            <T color={c.accent} w={2}>
              03 / 03
            </T>
            {title('verify')}
            {info(target)}
            <T size={20} w={1}>
              {t('which')} {challenge[step] + 1}
            </T>
            <Rise key={step} style={{ gap: 12 }}>
              {choices.map((w) => (
                <Button
                  key={w}
                  alt
                  label={w}
                  disabled={busy}
                  onPress={() => {
                    if (w !== correct) {
                      fail('retry')
                      return
                    }
                    fail(undefined)
                    if (step < 2) advance(step + 1)
                    else setup()
                  }}
                />
              ))}
            </Rise>
          </>
        )
      }
      case 'restore':
        return (
          <>
            {title('restore')}
            {info('local')}
            <BackupFields words={words} change={backup} t={t} />
            <Button
              label={t('next')}
              icon="go"
              disabled={busy || !readyWords(words)}
              onPress={() => setup(true)}
            />
          </>
        )
      case 'preview':
        return (
          <>
            {title('profile')}
            {info('identityHint')}
            {pending && values(pending)}
            <Button label={t('next')} icon="go" onPress={() => go('pin')} />
          </>
        )
      case 'locked':
      case 'disableLock':
      case 'pin':
        if (page === 'locked' && autoPrompt)
          return (
            <View style={center}>
              <Mark width={88} />
              <T size={22} w={2}>
                {biometric ? t('biometry') : ''}
              </T>
            </View>
          )
        return (
          <View style={center}>
            <Mark width={88} />
            <T size={24} w={2} style={{ textAlign: 'center' }}>
              {t(
                page === 'disableLock'
                  ? 'enterCurrent'
                  : page === 'locked'
                    ? 'unlock'
                    : first
                      ? 'repeat'
                      : 'pin'
              )}
            </T>
            <T size={14} color={c.muted} style={{ marginTop: 8 }}>
              {t('pinHint')}
            </T>
            {page === 'locked' && biometric && (
              <Button alt icon="shield" label={t('biometry')} onPress={authenticate} disabled={busy} />
            )}
            <PinDots n={digits.length} error={!!error} />
            <T size={14} color={error ? toneColor(c, 'danger') : c.accent} style={{ textAlign: 'center' }}>
              {busy ? t('wait') : error ? t(error) : ' '}
            </T>
            <View style={{ width: '100%', maxWidth: 320, gap: 8, marginTop: 12 }}>
              {['123', '456', '789', ' 0<'].map((line) => (
                <View key={line} style={spread}>
                  {line.split('').map((n) =>
                    n === ' ' ? (
                      <View key={n} style={{ width: 76 }} />
                    ) : (
                      <Touch
                        key={n}
                        label={n === '<' ? t('erase') : n}
                        disabled={busy}
                        onPress={() => (n === '<' ? input(digits.slice(0, -1)) : digit(n))}
                        style={{
                          width: 76,
                          height: 58,
                          borderRadius: 22,
                          backgroundColor: n === '<' ? 'transparent' : c.surface,
                        }}
                      >
                        {n === '<' ? (
                          <Icon name="back" />
                        ) : (
                          <T size={24} w={1}>
                            {n}
                          </T>
                        )}
                      </Touch>
                    )
                  )}
                </View>
              ))}
            </View>
          </View>
        )
      case 'success':
        if (!foreground || !reveal) return null
        return (
          <View style={center}>
            <Emblem replay={t('replay')} success />
            <Rise delay={460}>{title(created ? 'ready' : 'open')}</Rise>
          </View>
        )
      case 'network':
        return (
          <>
            {title('network')}
            <View style={{ backgroundColor: c.surface, borderRadius: 12, padding: 20, gap: 12 }}>
              <T color={c.accent} w={2}>
                XRPL Testnet
              </T>
              {info(net.seq > 0 ? 'verified' : net.seq === 0 ? 'checking' : 'disconnected')}
              {net.seq > 0 && (
                <>
                  <T size={32} w={2}>
                    #{net.seq}
                  </T>
                  <T size={14}>{net.host}</T>
                </>
              )}
            </View>
            {info('networkHelp')}
          </>
        )
      case 'settings':
        return (
          <>
            {title('settings')}
            {profile &&
              section(
                'protection',
                <>
                  {preference('appLock', !openAccess, changeLock, openAccess ? 'lockOffHelp' : 'lockOnHelp')}
                  {openAccess ? (
                    <View style={{ ...row, paddingVertical: 10 }}>
                      <Icon name="warning" color={toneColor(c, 'warning')} />
                      <T size={14} color={toneColor(c, 'warning')} style={{ flex: 1 }}>
                        {t('unlockedWarning')}
                      </T>
                    </View>
                  ) : (
                    <>
                      {preference('biometry', biometric, setBiometry, 'bioHelp')}
                      <View style={{ ...row, gap: 2 }}>
                        <View style={{ flex: 1 }}>
                          <Touch
                            label={t('autoLock')}
                            selected={showDelay}
                            disabled={busy}
                            onPress={() => toggleDelay(!showDelay)}
                            style={{ ...row, gap: 6 }}
                          >
                            <T size={15} w={1} style={{ flex: 1 }}>
                              {t('autoLock')}
                            </T>
                            <T color={c.accent} w={2} size={14}>
                              {delay ? delay + ' min' : t('never')}
                            </T>
                          </Touch>
                        </View>
                        {helpButton('autoLock', 'idleHelp')}
                      </View>
                      {showDelay &&
                        picker(
                          delays.map((n) => (n ? n + ' min' : t('never'))),
                          delays.indexOf(delay),
                          (i) =>
                            update(
                              (p) => ({ ...p, idleMinutes: delays[i] }),
                              () => toggleDelay(false)
                            )
                        )}
                    </>
                  )}
                </>
              )}
            {profile &&
              section(
                'notifications',
                <>
                  {preference('sound', !!profile.alerts?.sound, (sound) =>
                    update(
                      (p) => ({ ...p, alerts: { ...p.alerts, sound } }),
                      () => {
                        if (sound) alertTone()
                      }
                    )
                  )}
                  {preference(
                    'badge',
                    !!profile.alerts?.badge,
                    (enabled) => changeAlerts('badge', enabled),
                    'badgeHelp'
                  )}
                  {preference(
                    'backgroundAlerts',
                    !!profile.alerts?.background,
                    (enabled) => changeAlerts('background', enabled),
                    'backgroundHelp'
                  )}
                  {refreshProblem && (
                    <T color={toneColor(c, 'warning')} size={14}>
                      {t('backgroundError')}
                    </T>
                  )}
                  {__DEV__ && profile.alerts?.badge && (
                    <Button alt label={t('demoTitle')} onPress={testAlert} disabled={busy} />
                  )}
                  <Touch
                    label={t('osSettings')}
                    style={row}
                    onPress={() => Linking.openSettings().catch(() => fail('denied'))}
                  >
                    <T style={{ flex: 1 }} color={c.accent} w={1} size={15}>
                      {t('osSettings')}
                    </T>
                    <Icon name="go" color={c.accent} size={17} />
                  </Touch>
                </>
              )}
            {profile &&
              section(
                'chats',
                <>
                  {preference(
                    'quick',
                    !!profile.quickSend,
                    (enabled) => {
                      if (!enabled) return update((p) => ({ ...p, quickSend: false }))
                      const session = key.current
                      showDialog(t('quick'), t('warn'), [
                        { text: t('cancel'), style: 'cancel' },
                        {
                          text: t('quick'),
                          onPress: () => {
                            if (session && key.current === session) update((p) => ({ ...p, quickSend: true }))
                          },
                        },
                      ])
                    },
                    'warn'
                  )}
                  <ChatStyles t={t} busy={busy} save={(chatStyle) => update((p) => ({ ...p, chatStyle }))} />
                </>
              )}
            {section(
              'appearance',
              <>
                <View style={{ gap: 6, paddingVertical: 8 }}>
                  <T w={1} size={15}>
                    {t('language')}
                  </T>
                  {picker(languages, language, lang)}
                </View>
                <View style={{ gap: 6, paddingVertical: 8 }}>
                  <T w={1} size={15}>
                    {t('theme')}
                  </T>
                  {picker(modes.map(t), mode, theme)}
                </View>
                {preference('haptics', haptic, vibrate)}
                {preference('motion', reduced, mute, undefined, osReduced)}
              </>
            )}
            {profile && <Button alt label={t('lock')} disabled={busy} onPress={lockButton} icon="lock" />}
          </>
        )
      case 'profile':
        return (
          <>
            {title('profile')}
            {profile?.keys && <ContactCode p={profile} t={t} />}
            {profile && (
              <ProfileEditor
                p={profile}
                busy={busy}
                t={t}
                save={(persona, after) => update((p) => ({ ...p, persona }), after ?? (() => go('home')))}
                choose={(pin) => {
                  chooseChat({ pin, reviewProfile: true })
                  go('chat')
                }}
              />
            )}
            {profile && (
              <Balance
                key={profile.account}
                busy={busy}
                activate={() => {
                  const session = key.current
                  showDialog(t('faucet'), t('fundHelp') + '\n\n' + profile.account, [
                    { text: t('cancel'), style: 'cancel' },
                    {
                      text: t('faucet'),
                      onPress: () => {
                        if (!session || key.current !== session) return
                        job(async (active) => {
                          if (await funded(profile.account, active)) {
                            if (active()) refreshWallet((x) => x + 1)
                            return
                          }
                          if (!active()) return
                          await fund(profile.account, active)
                          if (active()) {
                            fail('sentRequest')
                            refreshWallet((x) => x + 1)
                          }
                        }, 'netError')
                      },
                    },
                  ])
                }}
                p={profile}
                t={t}
                reload={walletRefresh}
                done={setPulling}
              />
            )}
            {profile && values(profile)}
            {info('local')}
            <Button label={t('lock')} icon="lock" onPress={lockNow} />
          </>
        )
      case 'chat': {
        const session = key.current
        return (
          profile &&
          session && (
            <Chat
              exit={back}
              pull={pull}
              visible={visible}
              p={profile}
              destination={destination}
              inbox={inbox}
              error={error}
              t={t}
              busy={busy}
              run={(task, err) => {
                const current = latest.current
                if (key.current !== session || !current) return
                job(
                  async (active) =>
                    task(
                      active,
                      async (next) => {
                        await store(next, session, active)
                        if (haptic && active()) tap(true)
                      },
                      current
                    ),
                  err
                )
              }}
            />
          )
        )
      }
      case 'circle': {
        const session = key.current
        if (!profile || !session) return null
        return (
          <Community
            key={space === 'new' ? 'new' : space.owner + space.id}
            p={profile}
            t={t}
            pull={pull}
            configuring={configuring}
            configure={configureSpace}
            error={error}
            inbox={inbox}
            target={space}
            enter={enterSpace}
            busy={busy}
            exit={() => {
              configureSpace(false)
              go('home')
            }}
            run={(task, err) => {
              if (key.current !== session || !latest.current) return
              job((active) => task(active, (next) => store(next, session, active), latest.current!), err)
            }}
          />
        )
      }
      case 'vault': {
        const session = key.current
        if (!profile || !session) return null
        const active = () => key.current === session
        return (
          <VaultRoom
            initial={room}
            p={profile}
            t={t}
            backRef={vaultBack}
            drain={drain}
            active={active}
            save={(next) => store(next, session, active)}
            exit={() => {
              if (active()) go('home')
            }}
          />
        )
      }
      case 'home':
        if (profile?.keys && tab === 'groups')
          return (
            <SpaceShelf
              p={profile}
              busy={busy}
              t={t}
              enter={(target) => {
                fail(undefined)
                configureSpace(false)
                enterSpace(target)
                go('circle')
              }}
              edit={(i) => {
                edit(i)
                go('editor')
              }}
              rebuild={() => refreshMessages(true)}
            />
          )
        if (profile && tab === 'notes' && profile.keys)
          return (
            <>
              <VaultShelf
                p={profile}
                t={t}
                enter={(target) => {
                  revision.current++
                  enterRoom(target)
                  go('vault')
                }}
              />
              {profile.notes.map((item, i) => (
                <Touch
                  key={i}
                  label={item.title}
                  onPress={() => {
                    edit(i)
                    go('editor')
                  }}
                  style={{ ...row, padding: 16, borderRadius: 16, backgroundColor: c.surface }}
                >
                  <Icon name="notes" color={c.accent} />
                  <T limit={1} style={{ flex: 1 }}>
                    {item.title}
                  </T>
                  <Icon name="go" color={c.accent} />
                </Touch>
              ))}
            </>
          )
        return (
          profile && (
            <>
              {(tab === 'notes' || tab === 'groups') && <T color={c.muted}>{t('vaultKeys')}</T>}
              <List
                tab={tab}
                profile={profile}
                t={t}
                busy={busy}
                update={update}
                inbox={inbox}
                chat={(target) => {
                  chooseChat(target)
                  fail(undefined)
                  go('chat')
                }}
                edit={(i) => {
                  edit(i)
                  go('editor')
                }}
              />
            </>
          )
        )
      case 'editor':
        return (
          profile &&
          (tab === 'notes' || tab === 'groups') && (
            <Editor
              tab={tab}
              profile={profile}
              t={t}
              index={idx}
              disabled={busy}
              commit={(items) => {
                const session = key.current
                if (!session) return
                job(async (active) => {
                  const next = { ...latest.current!, [tab]: items }
                  await store(next, session, active)
                  if (active()) {
                    go('home')
                    if (haptic) tap(true)
                  }
                })
              }}
            />
          )
        )
    }
  }
  return (
    <DialogContext.Provider value={showDialog}>
      <ChatStyleProvider profile={profile} dark={palette === themes.dark}>
        <Colors.Provider value={c}>
          <Reduced.Provider value={reduced}>
            <Haptics.Provider value={haptic}>
              <UserActivity.Provider value={activity}>
                <SafeAreaView
                  onTouchStart={activity}
                  onTouchMove={activity}
                  style={{ flex: 1, backgroundColor: c.background }}
                >
                  <StatusBar
                    barStyle={c.background === themes.dark.background ? 'light-content' : 'dark-content'}
                  />
                  {saveWarning && page === 'home' && (
                    <Touch label={t('writeError')} onPress={() => warnSave(false)} style={{ padding: 12 }}>
                      <T size={14} color={c.accent}>
                        {t('writeError')}
                      </T>
                    </Touch>
                  )}
                  <KeyboardFrame
                    conversation={page === 'chat' || page === 'circle'}
                    accessibilityElementsHidden={!!dialog}
                    importantForAccessibility={dialog ? 'no-hide-descendants' : 'auto'}
                    pointerEvents={shield || dialog ? 'none' : 'auto'}
                    style={{
                      flex: 1,
                      opacity: shield ? 0 : 1,
                      alignSelf: 'center',
                      width: '100%',
                      maxWidth: 580,
                    }}
                  >
                    {page !== 'start' &&
                      page !== 'success' &&
                      page !== 'vault' &&
                      page !== 'circle' &&
                      page !== 'chat' && (
                        <View style={{ ...spread, paddingHorizontal: 18, paddingVertical: 6 }}>
                          {top ? (
                            <Touch
                              label={'XRPL Testnet · ' + t('network')}
                              onPress={() => settings('network')}
                            >
                              <View
                                style={{
                                  ...row,
                                  gap: 7,
                                  paddingHorizontal: 12,
                                  paddingVertical: 8,
                                  borderRadius: 30,
                                  backgroundColor: c.surface,
                                }}
                              >
                                <Icon name="network" color={net.seq > 0 ? c.accent : c.muted} size={16} />
                                <T w={2} color={net.seq > 0 ? c.accent : c.muted} size={12}>
                                  XRPL Testnet
                                </T>
                              </View>
                            </Touch>
                          ) : (
                            <Touch label={t('back')} onPress={back} disabled={busy}>
                              <Icon name="back" />
                            </Touch>
                          )}
                          {top ? (
                            <View style={row}>
                              {page === 'home' && (
                                <Touch label={t('profile')} onPress={() => go('profile')}>
                                  {profile?.persona ? (
                                    <Avatar index={profile.persona.avatar} size={38} />
                                  ) : (
                                    <Icon name="contacts" />
                                  )}
                                </Touch>
                              )}
                              <Touch label={t('settings')} onPress={() => settings('settings')}>
                                <Icon name="settings" />
                              </Touch>
                            </View>
                          ) : (
                            <View style={{ ...row, gap: 2 }}>
                              <Mark width={36} />
                              <T size={20} color={c.accent} w={2}>
                                xavuo.
                              </T>
                            </View>
                          )}
                        </View>
                      )}
                    {page === 'chat' || page === 'vault' || page === 'circle' ? (
                      <View style={{ flex: 1 }}>{screen()}</View>
                    ) : (
                      <ScrollView
                        key={page + tab}
                        refreshControl={pull}
                        contentContainerStyle={{ flexGrow: 1 }}
                        keyboardShouldPersistTaps="handled"
                      >
                        <ScreenEntry
                          style={{
                            flexGrow: 1,
                            gap: 18,
                            paddingHorizontal: 24,
                            paddingBottom: 20,
                            paddingTop: top ? 4 : 20,
                          }}
                        >
                          {loaded && osReduced !== undefined && screen()}
                          {!password && error && (
                            <T
                              color={
                                ['synced', 'sentRequest'].includes(error) ? c.accent : toneColor(c, 'danger')
                              }
                              style={{ textAlign: 'center' }}
                            >
                              {t(error)}
                            </T>
                          )}
                          {!password && busy && !pulling && (
                            <T style={{ textAlign: 'center' }}>{t('wait')}</T>
                          )}
                        </ScreenEntry>
                      </ScrollView>
                    )}
                    {page === 'home' && tab !== 'groups' && offers.length > 0 && (
                      <Rise>
                        <Touch
                          label={t('gInvited') + ' · ' + offers.length}
                          onPress={() => select('groups')}
                          style={{ ...row, paddingHorizontal: 22, backgroundColor: c.accent + '18' }}
                        >
                          <Icon name="groups" color={c.accent} />
                          <T w={2} color={c.accent} style={{ flex: 1 }}>
                            {t('gInvited')} · {offers.length}
                          </T>
                          <Icon name="go" color={c.accent} />
                        </Touch>
                      </Rise>
                    )}
                    {page === 'home' && (
                      <Tabs invitations={offers.length} unread={unread} tab={tab} set={select} t={t} />
                    )}
                  </KeyboardFrame>
                  {!!dialog && !shield && <Dialog value={dialog} dismiss={dismiss} t={t} />}
                </SafeAreaView>
              </UserActivity.Provider>
            </Haptics.Provider>
          </Reduced.Provider>
        </Colors.Provider>
      </ChatStyleProvider>
    </DialogContext.Provider>
  )
}
