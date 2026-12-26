import { OutboxContext } from './src/OutboxLane'
import { reconcileQueue, editOutbox, type Edit } from './src/outbox'
import { ResetScreen } from './src/ResetScreen'
import { PublicPanel, SelfAvatar } from './src/PublicPanel'
import { avatarSession, resetAvatars } from './src/avatarCache'
import { previewSlot } from './src/avatarDisk'
import { cleared } from './src/publicProfile'
import { TrustScreen } from './src/TrustScreen'
import { InstantSettings } from './src/InstantSettings'
import { configureInstant } from './src/instant'
import { randomId } from './src/vault'
import { Authorization } from './src/Authorization'
import { WalletChoices, Wallets, WatchPanel, NetworkSelector } from './src/Wallets'
import { MessageJourney } from './src/MessageJourney'
import {
  realm,
  selectRuntime,
  privateMode,
  hasRealKeys,
  quickWallets,
  switchWallet,
  walletId,
  wallets,
  CancelledSpend,
  type Spend,
  type PublicSpend,
  type Realm,
} from './src/realms'
import { xrp } from './src/cost'
import { ActivityScreen } from './src/ActivityScreen'
import { appearance, dark, light } from './src/avatars'
import React, { useState, useCallback, useRef, useEffect } from 'react'
import {
  AppState,
  BackHandler,
  Platform,
  PanResponder,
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
import { ChatStyleProvider, ChatStyles, WalletColor } from './src/chatStyle'
import { KeyboardFrame } from './src/keyboardFrame'
import { inactivity, delays, delayFor } from './src/inactivity'
import { UserActivity, Button, T, Input, PinDots, Mark, center, row, spread, useNetwork } from './src/ui'
import {
  generate,
  identify,
  financialKey,
  type RecoveryMode,
  type Profile,
  type Session,
  type Words,
} from './src/core'
import { unlockGate, unlockTiming, unlockSurface, type EntryMethod } from './src/autoUnlock'
import { ContactCode } from './src/contactCode'
import { Balance } from './src/balance'
import { incomingInvitations } from './src/groups'
import { markRead, arrival } from './src/unread'
import {
  allowDeviceAccess,
  avatarStorage,
  changePin,
  verifyCurrentPin,
  verifyBio,
  PinStorageUncertain,
  PinBioCancelled,
  ReusedPin,
  requireAppLock,
  readDeviceAccess,
  configureBio,
  unlockBio,
  hasTones,
  alertTone,
  badge,
  requestBadge,
  demoAlert,
  watchActivity,
  lockStatus,
  resetLocal,
  entropy,
  unlock,
  persist,
  tap,
  preferences,
} from './src/device'
import { Editor, List, Tabs, type Tab } from './src/workspace'
import { Avatar, ProfileEditor } from './src/avatar'
import type { Destination } from './src/inbox'
import { recoverNotes } from './src/vaultLedger'
import { VaultShelf, VaultRoom, type Room } from './src/vaultRoom'
import { Community, SpaceShelf, type Target } from './src/community'
import { Chat } from './src/chat'
import { watch, type InboxState } from './src/watch'
import { InsufficientFunds, HighFee } from './src/cost'
import { automaticPeer, configureReads, readsEnabled, readsLeft, dailyReads } from './src/receipts'
import { funded, fund, sync, sendAutomaticRead, network, type Active } from './src/transport'
import { ConnectionGuide } from './src/ConnectionGuide'
import { WordGuide, RecoveryGuide } from './src/WordGuide'
import { prepareQuiz } from './src/wordCheck'
import { RestoreWallet, readyWords } from './src/backup'

import { WalletRemovalScreen } from './src/WalletRemovalScreen'
import { authorizeRemoval, backupWallet } from './src/walletRemoval'
import { PaymentsScreen } from './src/PaymentsScreen'
import { TransferScreen } from './src/TransferScreen'
type Page =
  | 'start'
  | 'welcome'
  | 'intro'
  | 'seed'
  | 'restore'
  | 'preview'
  | 'pin'
  | 'disableLock'
  | 'currentPin'
  | 'newPin'
  | 'locked'
  | 'success'
  | 'home'
  | 'chat'
  | 'circle'
  | 'vault'
  | 'editor'
  | 'profile'
  | 'trust'
  | 'about'
  | 'audit'
  | 'editIdentity'
  | 'wallets'
  | 'walletSettings'
  | 'removeWallet'
  | 'walletCopy'
  | 'transfer'
  | 'payments'
  | 'settings'
  | 'network'
  | 'fault'
  | 'resetLocal'
const initial = { mnemonic: '', passphrase: '' }
const modes = ['dark', 'light', 'system'] as const

export default function App() {
  const [generation, restart] = useState(0)
  return (
    <SafeAreaProvider>
      <Client key={generation} restart={() => restart((n) => n + 1)} />
    </SafeAreaProvider>
  )
}
function Client({ restart }: { restart: () => void }) {
  const resetting = useRef(false)
  const { dialog, show: showDialog, dismiss } = useDialog()
  const [openAccess, setOpenAccess] = useState(false)
  const accessChange = useRef(Promise.resolve())
  const [page, go] = useState<Page>('start'),
    [language, lang] = useState(0),
    [mode, theme] = useState(0)

  const system = useColorScheme(),
    { height, width, fontScale } = useWindowDimensions(),
    small = height < 760,
    brandLimit = width < 350 ? 1.1 : 1.25,
    brandScale = Math.min(fontScale, brandLimit)
  const palette = themes[mode === 2 ? (system === 'light' ? 'light' : 'dark') : mode === 1 ? 'light' : 'dark']

  const [motion, mute] = useState(false),
    [haptic, vibrate] = useState(true),
    osReduced = useReduced()
  const reduced = motion || osReduced !== false
  const [tab, select] = useState<Tab>('messages'),
    [idx, edit] = useState(-1)
  const [profile, setProfile] = useState<Profile>(),
    [pending, preview] = useState<Profile>()
  const [initialRealm, setInitialRealm] = useState<Realm>('Testnet')
  const networkName = profile ? realm(profile) : initialRealm
  const t = (key: Key) => {
    if (
      networkName !== 'Mainnet' ||
      key === 'resetRisk' ||
      key === 'mainGroups' ||
      key === 'testDetails' ||
      key === 'alertDetails' ||
      key === 'testFunds' ||
      key === 'localAlerts'
    )
      return strings[key][language]
    if (key === 'local') return strings.walletRestore[language]
    if (key === 'warn') return strings.mainDetail[language]
    if (key === 'vaultIntro' || key === 'vaultRead') return strings.mainLocal[language]
    return strings[key][language].replace(/Testnet/g, 'Mainnet')
  }
  const spend = useRef<((ok: boolean) => void) | undefined>(undefined)
  const requestSpend = useRef<(s: Spend | PublicSpend) => Promise<boolean>>(async () => false)
  requestSpend.current = (s) =>
    new Promise((resolve) => {
      if (
        !profile ||
        (openAccess && profile.mainnet) ||
        (s.kind !== 'public' && !profile.mainnet) ||
        profile.account !== s.account ||
        spend.current ||
        AppState.currentState !== 'active'
      )
        return resolve(false)
      const finish = (ok: boolean) => {
        if (spend.current !== finish) return
        spend.current = undefined
        clearTimeout(timer)
        resolve(ok && AppState.currentState === 'active')
      }
      const timer = setTimeout(() => {
        if (spend.current === finish) {
          finish(false)
          dismiss()
        }
      }, 30000)
      spend.current = finish
      if (s.kind === 'public') {
        const { fields, locator } = s.change
        const message = [
          'XRPL ' + realm(profile) + ' · AccountSet',
          t('publicWarning'),
          s.account,
          ...(fields
            ? [
                t('displayName') + ' · ' + (fields.name || t('fieldOmitted')),
                t('publicBio') + ' · ' + (fields.bio || t('fieldOmitted')),
              ]
            : []),
          ...(locator
            ? [
                ...(s.previous !== cleared ? [t('publicReplace'), s.previous] : []),
                locator === cleared ? t('publicRemove') : 'NFT · ' + locator,
              ]
            : []),
          t('txFee') + ' · ' + s.fee + ' drops · ' + xrp(BigInt(s.fee)),
        ].join('\n\n')
        showDialog(
          t(profile.mainnet ? 'mainConfirm' : 'publicTitle'),
          message,
          [
            { text: t('cancel'), style: 'cancel', onPress: () => finish(false) },
            { text: t('publicCommit'), style: 'destructive', onPress: () => finish(true) },
          ],
          'danger'
        )
        return
      }
      const label: Key = (
        {
          text: 'publish',
          request: 'invite',
          read: 'notifyRead',
          edit: 'editMessage',
          profile: 'shareProfile',
        } as const
      )[s.kind]
      showDialog(
        t('mainConfirm'),
        [
          t(label) + (s.part ? ' · ' + t('partsProgress') + ' ' + s.part.join('/') : ''),
          t('mainDetail'),
          s.account + '\n↓\n' + s.destination,
          '1 drop + ' + s.fee + ' drops (' + t('txFee') + ')',
          t('gCost') + ' · ' + xrp(1n + BigInt(s.fee)),
          ...(s.text ? [t('body') + '\n«' + s.text + '»'] : []),
        ].join('\n\n'),
        [
          { text: t('cancel'), style: 'cancel', onPress: () => finish(false) },
          { text: t('mainSend'), style: 'destructive', onPress: () => finish(true) },
        ],
        'danger'
      )
    })
  useEffect(() => {
    if (!dialog) spend.current?.(false)
  }, [dialog])
  const c = {
    ...palette,
    muted: palette === themes.light ? '#53647B' : palette.muted,
    accent:
      page === 'success'
        ? palette.accent
        : (palette === themes.light ? light : dark)[appearance(profile).wallet],
  }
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
  const [tonesAvailable, showTones] = useState(false)
  useEffect(() => {
    void hasTones().then(showTones)
  }, [])
  const [visibleChat, viewChat] = useState<string>()
  const visible = useCallback((address?: string) => {
    reading.current = address
    viewChat(address)
  }, [])
  const directUnread = profile?.unread?.length ?? 0
  const groupUnread = profile?.groupUnread?.length ?? 0
  const unread = directUnread + groupUnread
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
      if (profile.alerts?.sound && offers.some((hash) => !last?.offers.includes(hash)))
        alertTone(profile.alerts.tone)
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
    watchActivity(profile, t('activityLabel'), offers.length + groupUnread)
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
    networkName,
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
    if (!next || !latest.current || walletId(next) !== walletId(latest.current)) {
      if (next) setInitialRealm(realm(next))
      spend.current?.(false)
      selectRuntime(next, (value) => requestSpend.current(value))
      if (next?.account && key.current)
        void avatarSession().disk.start(key.current.key, walletId(next), avatarStorage)
    }
    latest.current = next
    setProfile(next)
  }
  // A manual operation supersedes a stale history read. Finish any native
  // atomic write already in progress before writing another snapshot.
  const editingQueue = useRef(0)
  async function editQueue(edit: Edit) {
    const session = key.current
    if (
      !session ||
      !profile ||
      !latest.current ||
      walletId(profile) !== walletId(latest.current) ||
      locking.current
    )
      throw Error('Locked')
    editingQueue.current++
    try {
      await store(
        (current) => editOutbox(current, edit),
        session,
        () => key.current === session && !!latest.current && walletId(latest.current) === walletId(profile)
      )
    } finally {
      editingQueue.current--
    }
  }
  async function store(
    snapshot: Profile | ((current: Profile) => Profile),
    session: Session,
    active: Active,
    claim?: string
  ) {
    const save = writes.current.then(async () => {
      if (!active() || key.current !== session) throw Error()
      const last = latest.current
      if (!last) throw Error('Locked')
      let next = typeof snapshot === 'function' ? snapshot(last) : reconcileQueue(last, snapshot, claim)
      const tone = arrival(latest.current, next)
      if (reading.current && AppState.currentState === 'active') next = markRead(next, reading.current)
      if (!(await persist(next, session, active))) throw Error('Storage')
      if (!active() || key.current !== session) throw Error()
      adopt(next)
      if (tone && AppState.currentState === 'active') alertTone(tone)
    })
    writes.current = save.catch(() => {})
    return save
  }
  const [words, backup] = useState<Words>(initial),
    [quiz, setQuiz] = useState<string[][]>([])
  const [digits, input] = useState(''),
    [first, confirm] = useState(''),
    [error, fail] = useState<Key>(),
    [busy, working] = useState(false)
  const [entryMethod, setEntryMethod] = useState<EntryMethod>('pin')
  const timing = unlockTiming(entryMethod, Platform.OS === 'ios', reduced)
  const [returnPage, origin] = useState<Page>('welcome')
  const wordBack = useRef<(() => boolean) | undefined>(undefined)
  const epoch = useRef(0),
    key = useRef<Session | undefined>(undefined),
    attempts = useRef(0),
    wait = useRef(0)
  const net = useNetwork(profile || page === 'network' ? networkName : undefined)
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

  const [managedId, manage] = useState('')
  const [picked, pick] = useState('')
  const importedSettings = useRef('')
  // Android's document picker backgrounds and locks the app. Retain ciphertext only.
  useEffect(() => {
    if (
      picked &&
      picked !== 'saved' &&
      loaded &&
      foreground &&
      ((page === 'home' && profile) || page === 'welcome')
    ) {
      go('transfer')
    }
  }, [picked, loaded, foreground, page, profile])
  useEffect(() => {
    if (!picked) return
    const timer = setTimeout(() => pick(''), picked === 'saved' ? 30000 : 300000)
    return () => clearTimeout(timer)
  }, [picked])
  async function verifyAction(code: string) {
    const session = key.current
    if (!session || Date.now() < wait.current) return false
    try {
      if (biometric) await verifyBio(session, t('biometry'), t('cancel'))
      else await verifyCurrentPin(code, session)
      if (key.current !== session) return false
      attempts.current = wait.current = 0
      return true
    } catch {
      if (key.current === session && !biometric && ++attempts.current >= 3)
        wait.current = Date.now() + Math.min(60000, 1000 * 2 ** (attempts.current - 3))
      return false
    }
  }
  function wipe() {
    manage('')
    importedSettings.current = ''
    input('')
    confirm('')
    backup(initial)
    preview(undefined)
    fail(undefined)
    setQuiz([])
  }
  function lockNow() {
    gate.stop()
    lock()
  }
  function lock() {
    if (locking.current) return
    const flush = drain.current ?? (editingQueue.current ? () => writes.current : undefined)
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
    writes.current
      .then(lockStatus)
      .then(({ exists, enabled }) => {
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
        // Android device confirmation temporarily backgrounds the locked screen.
        if (resetting.current && !key.current) return
        alertTone(0)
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
    if (!profile && !words.mnemonic && !pending && page !== 'transfer' && page !== 'restore') return
    const timer = inactivity(delay, lockNow)
    countdown.current = timer
    return () => {
      timer.stop()
      countdown.current = undefined
    }
  }, [profile?.account, !!words.mnemonic, !!pending, delay, page === 'transfer', page === 'restore'])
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
      timing.lead
    )
    return () => clearTimeout(timer)
  }, [page, foreground, timing.lead])
  useEffect(() => {
    if (page !== 'success' || !foreground || !reveal) return
    const timer = setTimeout(() => {
      if (AppState.currentState === 'active' && key.current) go('home')
    }, timing.visible)
    return () => clearTimeout(timer)
  }, [page, foreground, reveal, timing.visible])
  const chatBack = useRef<(() => boolean) | undefined>(undefined)
  function back() {
    if (dialog) {
      dismiss()
      return
    }
    if (busy) return
    if ((page === 'chat' || page === 'audit') && chatBack.current?.()) return
    if (page === 'removeWallet' || page === 'walletCopy' || page === 'walletSettings') {
      manage('')
      fail(undefined)
      go('wallets')
      return
    }
    if (page === 'transfer') {
      pick('')
      go(profile ? 'settings' : 'welcome')
      return
    }
    if (page === 'wallets') {
      fail(undefined)
      go('settings')
      return
    }
    if (page === 'payments' || page === 'trust' || page === 'audit' || page === 'editIdentity') {
      go('profile')
      return
    }
    if (page === 'disableLock' || page === 'currentPin' || page === 'newPin') {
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
    if (page === 'resetLocal') {
      go('locked')
      return
    }
    if (page === 'network') {
      go('about')
      return
    }
    if (page === 'about' || page === 'settings') {
      go(returnPage)
      return
    }
    if (page === 'editor' || page === 'profile' || page === 'chat' || page === 'circle') {
      go('home')
      return
    }
    if (page === 'seed' && wordBack.current?.()) return
    if (page === 'intro' && profile) {
      wipe()
      go('wallets')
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
  const canGoBack =
    !busy && !shield && !dialog && !['welcome', 'locked', 'start', 'fault', 'home', 'success'].includes(page)
  const edgePage = useRef<Page | undefined>(undefined)
  const navigate = useRef({ back, page, canGoBack })
  navigate.current = { back, page, canGoBack }
  const [edge] = useState(() =>
    PanResponder.create({
      onStartShouldSetPanResponder: (_, g) => navigate.current.canGoBack && g.numberActiveTouches === 1,
      onPanResponderGrant: () => {
        edgePage.current = navigate.current.page
      },
      onPanResponderRelease: (_, g) => {
        const n = navigate.current
        if (
          n.canGoBack &&
          n.page === edgePage.current &&
          g.dx > Math.abs(g.dy) * 1.6 &&
          (g.dx >= 78 || (g.dx > 38 && g.vx > 0.45))
        )
          n.back()
        edgePage.current = undefined
      },
      onPanResponderTerminate: () => {
        edgePage.current = undefined
      },
    })
  )
  const running = useRef<number | undefined>(undefined)
  const savingReceipt = useRef(false)
  const [viewed, setViewed] = useState<string[]>([])
  const viewedMessages = useCallback((hashes: string[]) => {
    setViewed((prev) => {
      const all = new Set([...prev, ...hashes])
      return all.size === prev.length ? prev : [...all]
    })
  }, [])
  useEffect(() => {
    setViewed([])
  }, [profile?.account, profile?.autoReadAfter, networkName])
  useEffect(() => {
    if (profile?.mainnet && !readsLeft(profile) && viewed.length) setViewed([])
  }, [profile, viewed])
  // Background work never takes the foreground job lock. Yield to any user
  // operation before signing and invalidate concurrent history snapshots on save.
  const sendingRead = useRef(false)
  const [readTurn, advanceRead] = useState(0)
  useEffect(() => {
    const session = key.current
    if (
      !session ||
      !profile ||
      busy ||
      !foreground ||
      shield ||
      dialog ||
      !viewed.length ||
      !readsEnabled(profile) ||
      (profile.mainnet && openAccess) ||
      sendingRead.current
    )
      return
    const hash = viewed.find((h) => automaticPeer(profile, h))
    if (!hash) return
    let cancelled = false
    const timer = setTimeout(async () => {
      const snapshot = latest.current
      if (snapshot !== profile || sendingRead.current) return
      const peer = automaticPeer(snapshot, hash)
      if (!peer) return
      let version = revision.current
      let saved = false
      const active = () =>
        key.current === session &&
        !locking.current &&
        AppState.currentState === 'active' &&
        (saved ||
          (!cancelled &&
            version === revision.current &&
            running.current === undefined &&
            latest.current === snapshot &&
            !editingQueue.current))
      if (!active()) return
      sendingRead.current = true
      try {
        await sendAutomaticRead(snapshot, hash, entropy, active, async (next) => {
          if (!active()) throw Error('Interrupted')
          version = ++revision.current
          savingReceipt.current = true
          try {
            await store(next, session, active)
            saved = true
          } finally {
            savingReceipt.current = false
          }
        })
      } catch {
        if (active() && !saved) {
          // No automatic loop on insufficient funds or network errors.
          setViewed((list) => list.filter((h) => h !== hash))
          fail('readFailed')
        }
      } finally {
        sendingRead.current = false
        if (saved) setViewed((list) => list.filter((h) => h !== hash))
        advanceRead((n) => n + 1)
      }
    }, 250)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [profile, busy, foreground, shield, dialog, viewed, readTurn, openAccess])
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
        const active = () =>
          enabled() && version === revision.current && !savingReceipt.current && running.current === undefined
        if (!snapshot || !active()) return 'idle'
        const result = await sync(snapshot, active)
        if (!active() || latest.current !== snapshot) return 'idle'
        const next = result.profile
        const growth = (next.letters?.length ?? 0) - (snapshot.letters?.length ?? 0)
        const changed =
          growth > 0 ||
          snapshot.paymentJob !== next.paymentJob ||
          snapshot.settled !== next.settled ||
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
  }, [monitoring, profile?.account, networkName])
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
    } catch (err) {
      if (active() && !(err instanceof CancelledSpend))
        fail(err instanceof InsufficientFunds ? 'lowFunds' : err instanceof HighFee ? 'highFee' : message)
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
    (!!profile?.keys &&
      !(profile.mainnet && page === 'home' && (tab === 'notes' || tab === 'groups')) &&
      (page === 'home' || page === 'circle' || page === 'chat'))
  const pull = canPull ? (
    <RefreshControl
      refreshing={page === 'network' ? net.seq === 0 : pulling}
      tintColor={c.accent}
      colors={[c.accent]}
      progressBackgroundColor={c.surface}
      accessibilityLabel={t(page === 'home' && tab === 'notes' ? 'vaultSync' : 'sync')}
      enabled={!busy || pulling}
      onRefresh={() => {
        if (pulling || busy) return
        if (page === 'network') return net.refresh()
        setPulling(true)
        if (page === 'profile') refreshWallet((x) => x + 1)
        else if (page === 'home' && tab === 'notes') {
          const session = key.current
          void job(async (active) => {
            if (!session || !latest.current?.keys) return
            const current = latest.current
            const found = await recoverNotes(current, active)
            if (active() && found.profile !== current) await store(found.profile, session, active)
            if (active()) fail(found.coverage.gap ? 'gap' : found.coverage.origin ? 'synced' : 'partial')
          }, 'readFailure').finally(() => setPulling(false))
        } else void refreshMessages().finally(() => setPulling(false))
      }}
    />
  ) : undefined
  function setup(restored?: Words, mode: RecoveryMode = 'split') {
    job(async (active) => {
      if (networkName === 'Mainnet' && (!privateMode || (profile && openAccess))) throw Error('Locked')
      const data = await identify(restored ?? words, networkName === 'Mainnet', mode)
      if (!active()) return
      if (profile) {
        showDialog(
          t('save') + ' · ' + networkName,
          data.account + '\n\n' + t('freeLocal'),
          [
            { text: t('cancel'), style: 'cancel' },
            {
              text: t('save'),
              onPress: () => {
                if (active() && latest.current && walletId(latest.current) === walletId(profile))
                  changeWallet(networkName, data.account, data)
              },
            },
          ],
          'info'
        )
        return
      }
      preview(data)
      setQuiz([])
      backup(initial)
      go(restored ? 'preview' : 'pin')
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
    if (page === 'newPin') {
      input('')
      if (!first) {
        confirm(value)
        return
      }
      confirm('')
      if (first !== value) {
        fail('mismatch')
        return
      }
      const expected = key.current
      if (!expected) return
      job(async (active) => {
        const live = () => active() && key.current === expected
        const commit = writes.current.then(async () => {
          if (!live()) return
          const result = await changePin(
            expected,
            first,
            value,
            openAccess ? 'device' : biometric ? 'bio' : 'pin',
            live,
            t('biometry'),
            t('cancel')
          )
          if (!live()) {
            result.session.key.fill(0)
            return
          }
          key.current = result.session
          expected.key.fill(0)
          resetAvatars()
          void avatarStorage.clear().catch(() => {})
          if (result.profile.account)
            void avatarSession().disk.start(result.session.key, walletId(result.profile), avatarStorage)
          adopt(result.profile)
          wipe()
          go('settings')
          if (haptic) tap(true)
          showDialog(
            t('pinSaved'),
            t(result.cleaned ? 'pinHint' : 'pinCleanup'),
            [],
            result.cleaned ? 'info' : 'warning'
          )
        })
        writes.current = commit.catch(() => {})
        try {
          await commit
        } catch (e) {
          if (!active()) return
          if (e instanceof PinStorageUncertain) {
            lockNow()
            return
          }
          fail(
            e instanceof ReusedPin ? 'samePin' : e instanceof PinBioCancelled ? 'pinCancelled' : 'pinFailed'
          )
        }
      })
      return
    }
    if (page === 'disableLock' || page === 'currentPin') {
      const expected = key.current
      if (!expected) return
      job(async (active) => {
        input('')
        await verifyCurrentPin(value, expected).catch(() => {
          if (active() && ++attempts.current >= 3)
            wait.current = Date.now() + Math.min(60000, 1000 * 2 ** (attempts.current - 3))
          throw Error()
        })
        if (!active() || key.current !== expected) return
        attempts.current = 0
        wait.current = 0
        if (page === 'currentPin') {
          go('newPin')
          return
        }
        const change = allowDeviceAccess(
          expected,
          () => active() && key.current === expected && AppState.currentState === 'active'
        )
        accessChange.current = change.catch(() => {})
        try {
          await change
        } catch {
          const { enabled } = await lockStatus().catch(() => ({ enabled: false }))
          if (active()) {
            fail('storage')
            setBio(enabled)
          }
          return
        }
        if (!active()) return
        setBio(false)
        setOpenAccess(true)
        wipe()
        go('settings')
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
          const prefs = importedSettings.current
          if (prefs && page === 'pin') {
            lang(Number(prefs[0]))
            theme(Number(prefs[1]))
            mute(prefs[2] === '1')
            vibrate(prefs[3] === '1')
          }
          setEntryMethod(page === 'pin' && !prefs ? 'create' : 'pin')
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
  function settings(next: 'settings' | 'network' | 'about') {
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
        {p.pin ? (
          <>
            <T size={14} color={c.muted}>
              {t('fingerprint')}
            </T>
            <T select size={14} color={c.accent}>
              {p.pin.match(/.{4}/g)?.join(' ')}
            </T>
          </>
        ) : (
          <T color={c.accent}>{t('fundsOnly')}</T>
        )}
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
  function toneChoice(tone: number, label: string) {
    const selected = (profile?.alerts?.sound ? (profile.alerts.tone ?? 1) : 0) === tone
    return (
      <Touch
        label={label}
        selected={selected}
        disabled={busy}
        onPress={() => {
          alertTone(tone)
          update((p) => ({ ...p, alerts: { ...p.alerts, tone, sound: tone > 0 } }))
        }}
        style={{
          borderRadius: 14,
          paddingHorizontal: 3,
          paddingVertical: 8,
          backgroundColor: selected ? c.accent : c.surface,
        }}
      >
        <T
          size={14}
          w={selected ? 2 : 1}
          color={selected ? c.onAccent : c.text}
          style={{ textAlign: 'center' }}
        >
          {label}
        </T>
      </Touch>
    )
  }
  const changingPin = page === 'currentPin' || page === 'newPin'
  const password = changingPin || page === 'locked' || page === 'pin' || page === 'disableLock'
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
    if (!enabled && profile && hasRealKeys(profile)) return showDialog(t('appLock'), t('mainLock'))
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
      if (Platform.OS === 'ios') setAutoPrompt(true)
      const reason = t(Platform.OS === 'ios' ? 'unlocking' : 'biometry')
      const opened = await unlockBio(reason, t('cancel')).catch((error) => {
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
      setEntryMethod('biometric')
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
  const choices = profile && (page === 'home' || page === 'profile') ? quickWallets(profile) : []
  const canSwitch = choices.length > 1
  function pickWallet() {
    const session = key.current
    if (!session || !profile || !canSwitch || busy || locking.current) return
    const owner = walletId(profile)
    showDialog(
      t('switchWallet'),
      <WalletChoices
        choices={choices}
        network={networkName}
        t={t}
        onPick={(account) => {
          dismiss()
          const current = latest.current
          if (
            !current ||
            key.current !== session ||
            locking.current ||
            AppState.currentState !== 'active' ||
            walletId(current) !== owner ||
            !quickWallets(current).some((w) => w.account === account && !w.selected)
          )
            return
          changeWallet(networkName, account)
        }}
      />,
      [{ text: t('cancel'), style: 'cancel' }],
      'info'
    )
  }
  function changeWallet(network: Realm, account?: string, added?: Profile) {
    const session = key.current
    if (!session || !profile) return
    if (added?.mainnet && (!privateMode || openAccess)) return showDialog(t('appLock'), t('mainLock'))
    job(async (active) => {
      await writes.current
      if (!active() || !latest.current || key.current !== session || locking.current) return
      const next = switchWallet(latest.current, network, account, added)
      if (next.mainnet && financialKey(next) && openAccess) throw Error()
      if (latest.current.alerts?.background) await watchActivity(undefined, '')
      if (!active()) return
      visible()
      await store(next, session, active)
      if (!active()) return
      if (!next.alerts?.badge) badge(0, '', false)
      resetWalletView()
      go(next.account ? 'home' : 'wallets')
    }, 'storage')
  }
  function resetWalletView() {
    wipe()
    select('messages')
    showInbox('checking')
    enterSpace('new')
    enterRoom({ kind: 'new' })
    configureSpace(false)
    setPulling(false)
    chooseChat({})
  }
  function removeLocal(code: string) {
    const session = key.current
    if (!session || !profile || !managedId) return
    job(async (active) => {
      await writes.current
      const current = () => active() && key.current === session && latest.current === profile
      const removed = await authorizeRemoval(
        profile,
        managedId,
        () => verifyAction(code),
        current,
        async (next) => {
          const switching = walletId(profile) === managedId
          if (switching) await watchActivity(undefined, '')
          if (!current()) throw Error('Session changed')
          try {
            await store(next, session, active)
          } catch (error) {
            if (switching && current())
              await watchActivity(profile, t('activityLabel'), offers.length + groupUnread)
            throw error
          }
          if (!active()) return
          void avatarStorage.save(previewSlot(session.key, managedId), '').catch(() => {})
          if (switching && !next.alerts?.badge) badge(0, '', false)
          visible()
          pick('')
          resetWalletView()
          go('wallets')
          showDialog(
            t('removeDone'),
            realm(profile) + ' · ' + backupWallet(profile, managedId).account,
            [],
            'info'
          )
        }
      )
      if (!removed && active()) fail(Date.now() < wait.current ? 'wait' : 'authFail')
    })
  }
  function networkSwitch() {
    if (profile) return <NetworkSelector network={networkName} choose={changeWallet} busy={busy} />
    if (returnPage === 'welcome' && privateMode)
      return <NetworkSelector network={initialRealm} choose={setInitialRealm} busy={busy} />
    return <Button alt label={t('unlockWallets')} onPress={() => go(returnPage)} />
  }
  const formScroll = useRef<React.ComponentRef<typeof ScrollView>>(null)
  const startForm = useCallback(() => formScroll.current?.scrollTo({ y: 0, animated: false }), [])
  function transferLink() {
    return (
      <>
        {picked === 'saved' && <T color={c.accent}>{t('moveSaved')}</T>}
        <Button
          alt
          icon="shield"
          label={t(picked && picked !== 'saved' ? 'moveUnlock' : 'moveTitle')}
          disabled={busy}
          onPress={() => {
            if (picked === 'saved') pick('')
            go('transfer')
          }}
        />
      </>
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
      case 'removeWallet': {
        if (!profile || !managedId || !wallets(profile).some((w) => walletId(w) === managedId)) return null
        const target = backupWallet(profile, managedId)
        return (
          <WalletRemovalScreen
            target={target}
            last={wallets(profile).filter((w) => realm(w) === networkName).length === 1}
            t={t}
            busy={busy}
            bio={biometric}
            backup={() => {
              fail(undefined)
              go('walletCopy')
            }}
            cancel={back}
            remove={removeLocal}
          />
        )
      }
      case 'walletCopy':
      case 'transfer':
        return (
          <TransferScreen
            top={startForm}
            backupOnly={page === 'walletCopy'}
            p={page === 'walletCopy' && profile ? backupWallet(profile, managedId) : profile}
            t={t}
            locked={!openAccess}
            bio={biometric}
            verify={verifyAction}
            file={picked === 'saved' ? '' : picked}
            pick={pick}
            exit={() => {
              if (page === 'walletCopy') {
                manage('')
                go('wallets')
              } else go(profile ? 'settings' : 'welcome')
            }}
            settings={[language, mode, Number(motion), Number(haptic)].join('')}
            save={async (next, prefs) => {
              if (page === 'walletCopy') throw Error()
              const session = key.current
              if (profile) {
                if (!session || profile !== latest.current || busy) throw Error()
                await store(next, session, () => key.current === session)
                if (key.current === session) go('home')
              } else {
                if (session || latest.current) throw Error()
                wipe()
                importedSettings.current = prefs
                preview(next)
                go('pin')
              }
            }}
          />
        )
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
            <MessageJourney t={t} />
            {privateMode && (
              <View style={{ gap: 8 }}>
                <T w={2}>{t('network')}</T>
                <NetworkSelector network={initialRealm} choose={setInitialRealm} busy={busy} />
              </View>
            )}
            <Rise delay={580} style={{ gap: 12 }}>
              <Button label={t('create')} icon="go" onPress={() => go('intro')} />
              <Button label={t('restore')} icon="recover" alt onPress={() => go('restore')} />
              {transferLink()}
            </Rise>
            {initialRealm === 'Testnet' && (
              <Rise delay={720} style={{ paddingVertical: 8 }}>
                {hint('lab')}
              </Rise>
            )}
          </>
        )
      case 'intro':
        return (
          <>
            <Icon name="shield" color={c.accent} size={52} />
            {title('intro')}
            <T w={2} color={c.accent}>
              XRPL {networkName}
            </T>
            <RecoveryGuide t={t} />
            <T>{t('backup')}</T>
            <Button
              label={t('reveal')}
              disabled={busy}
              icon="go"
              onPress={() =>
                job(async (active) => {
                  const w = generate(await entropy())
                  if (!active()) return
                  const questions = await prepareQuiz(w, entropy)
                  if (active()) {
                    backup(w)
                    setQuiz(questions)
                    go('seed')
                  }
                })
              }
            />
          </>
        )
      case 'seed':
        if (quiz.length !== 36 || !readyWords(words)) return null
        return (
          <WordGuide
            words={words}
            quiz={quiz}
            t={t}
            network={networkName}
            busy={busy}
            backRef={wordBack}
            cancel={() => {
              wipe()
              go(profile ? 'wallets' : 'welcome')
            }}
            finish={() => setup()}
          />
        )
      case 'restore':
        return (
          <>
            {title('restore')}
            <T w={2} color={c.accent}>
              XRPL {networkName}
            </T>
            <RestoreWallet t={t} busy={busy} restore={setup} />
          </>
        )
      case 'preview':
        return (
          <>
            {title('profile')}
            {pending && (
              <T color={c.accent} w={2}>
                XRPL {networkName} ·{' '}
                {t(
                  pending.recovery === 'funds'
                    ? 'fundsOnly'
                    : pending.recovery === 'split'
                      ? 'fullWallet'
                      : 'legacyWallet'
                )}
              </T>
            )}
            {info(pending?.recovery === 'funds' ? 'checkFundsAddress' : 'identityHint')}
            {pending && values(pending)}
            <Button label={t('next')} icon="go" onPress={() => go('pin')} />
          </>
        )
      case 'resetLocal':
        return (
          <ResetScreen
            t={t}
            busy={busy}
            cancel={back}
            reset={() => {
              if (busy || resetting.current || key.current || profile || AppState.currentState !== 'active')
                return
              job(async (active) => {
                resetting.current = true
                try {
                  await writes.current
                  await accessChange.current
                  if (!active() || key.current || AppState.currentState !== 'active') return
                  if ((await resetLocal(t('eraseFinal'))) && active()) restart()
                } finally {
                  resetting.current = false
                }
              }, 'resetFailed')
            }}
          />
        )
      case 'locked':
      case 'currentPin':
      case 'newPin':
      case 'disableLock':
      case 'pin':
        if (page === 'locked' && autoPrompt)
          return (
            <View style={center}>
              <Colors.Provider value={palette}>
                <Mark width={88} />
              </Colors.Provider>
              <T size={22} w={2}>
                {biometric ? t('biometry') : ''}
              </T>
            </View>
          )
        return (
          <View style={center}>
            <Colors.Provider value={palette}>
              <Mark width={88} />
            </Colors.Provider>
            <T size={24} w={2} style={{ textAlign: 'center' }}>
              {t(
                page === 'newPin'
                  ? first
                    ? 'repeatNew'
                    : 'chooseNew'
                  : page === 'currentPin' || page === 'disableLock'
                    ? 'enterCurrent'
                    : page === 'locked'
                      ? 'unlock'
                      : first
                        ? 'repeat'
                        : 'pin'
              )}
            </T>
            <T size={14} color={c.muted} style={{ marginTop: 8 }}>
              {changingPin
                ? (page === 'currentPin' ? 1 : first ? 3 : 2) + ' / 3  ·  ' + t('changePin')
                : t('pinHint')}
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
            {page === 'locked' && (
              <Touch
                label={t('forgotPin')}
                disabled={busy}
                onPress={() => {
                  input('')
                  fail(undefined)
                  go('resetLocal')
                }}
              >
                <T size={15} color={c.accent} w={1}>
                  {t('forgotPin')}
                </T>
              </Touch>
            )}
          </View>
        )
      case 'success':
        if (!foreground || !reveal) return null
        return (
          <View style={center}>
            <Emblem replay={t('replay')} success quick={timing.quick} />
            <Rise delay={timing.caption}>{title(entryMethod === 'create' ? 'ready' : 'open')}</Rise>
          </View>
        )
      case 'about':
        return (
          <>
            <View style={{ alignItems: 'center', gap: 10 }}>
              <Colors.Provider value={palette}>
                <Emblem replay={t('replay')} small />
              </Colors.Provider>
              <T size={22} w={2}>
                Privacy is ownership.
              </T>
              <T size={15} color={c.muted}>
                Your data. Your keys. Your freedom.
              </T>
            </View>
            {title('about')}
            <T>{t('vision')}</T>
            <ConnectionGuide t={t} />
            <MessageJourney t={t} />
            {(['privateChat', 'publicLedger'] as const).map((k, i) => (
              <Rise
                key={k}
                delay={80 * i}
                style={{ ...row, backgroundColor: c.surface, borderRadius: 18, padding: 16 }}
              >
                <Icon name={i === 0 ? 'messages' : 'network'} color={c.accent} />
                <T style={{ flex: 1 }} size={15}>
                  {t(k)}
                </T>
              </Rise>
            ))}
            <RecoveryGuide t={t} />
            <Touch style={spread} label={t('network')} onPress={() => go('network')}>
              <T w={2} color={c.accent}>
                XRPL {networkName}
              </T>
              <Icon name="go" />
            </Touch>
          </>
        )
      case 'network':
        return (
          <>
            {title('network')}
            {networkSwitch()}
            <View style={{ backgroundColor: c.surface, borderRadius: 12, padding: 20, gap: 12 }}>
              <T color={c.accent} w={2}>
                XRPL {networkName}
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
      case 'walletSettings': {
        const target = profile && wallets(profile).find((w) => walletId(w) === managedId)
        if (!target?.keys || realm(target) !== networkName) return null
        const enabled = readsEnabled(target)
        const real = !!target.mainnet
        const activate = (code: string, limit?: number | null) => {
          const session = key.current
          if (!session || !profile || busy || (real && (openAccess || !privateMode))) return
          void job(async (active) => {
            if (real && !(await verifyAction(code))) {
              if (active()) fail('authFail')
              return
            }
            // Face ID can return just before iOS resumes the active scene.
            for (let i = 0; real && active() && AppState.currentState === 'inactive' && i < 20; i++)
              await new Promise<void>((resolve) => setTimeout(resolve, 50))
            const live = () =>
              active() &&
              key.current === session &&
              AppState.currentState === 'active' &&
              !locking.current &&
              latest.current === profile
            if (!live()) return
            if (limit !== undefined) {
              if (!real || !privateMode || openAccess) throw Error('Locked')
              const id = await randomId(entropy)
              await store((p) => configureInstant(p, managedId, { id, limit }), session, live)
              return
            }
            const high = await network(live, async (_, seq) => seq, true)
            await store((p) => configureReads(p, managedId, high), session, live)
          }, 'netError')
        }
        return (
          <>
            {title('walletSettings')}
            <View style={{ gap: 6 }}>
              <T w={2} color={real ? toneColor(c, 'warning') : c.accent}>
                {target.persona?.name ? target.persona.name + ' · ' : ''}
                {real ? t('payReal') : 'XRPL Testnet'}
              </T>
              <T size={14} select>
                {target.account}
              </T>
              <T size={14} color={c.muted}>
                {t(target.recovery === 'split' ? 'splitHint' : 'legacyHint')}
              </T>
            </View>
            {real && privateMode && !openAccess && (
              <InstantSettings
                key={'instant.' + managedId}
                t={t}
                target={target}
                busy={busy}
                bio={biometric}
                enable={activate}
                disable={() => update((p) => configureInstant(p, managedId))}
              />
            )}
            <View style={{ gap: 14, borderRadius: 20, padding: 16, backgroundColor: c.surface }}>
              <View style={row}>
                <Icon name="doubleCheck" color={c.accent} />
                <T w={2} style={{ flex: 1 }}>
                  {t(enabled ? 'readEnabled' : 'autoRead')}
                </T>
                {enabled && helpButton('autoRead', 'autoReadHelp')}
              </View>
              {!enabled && <T size={14}>{t('autoReadHelp')}</T>}
              {real && (
                <>
                  <T w={1} color={toneColor(c, 'warning')} size={14}>
                    {t('realReadCost')}
                  </T>
                  <T size={14} w={2}>
                    {t('readSlots')} · {readsLeft(target)}/{dailyReads}
                  </T>
                  <T size={13} color={c.muted}>
                    {t('readDevice')}
                  </T>
                </>
              )}
              {enabled ? (
                <Button
                  alt
                  disabled={busy}
                  label={t('disableRead')}
                  onPress={() => update((p) => configureReads(p, managedId))}
                />
              ) : (
                <Authorization
                  key={managedId}
                  t={t}
                  busy={busy}
                  bio={biometric}
                  required={real}
                  disabled={real && (openAccess || !privateMode)}
                  label={t('enableRead')}
                  run={activate}
                />
              )}
            </View>
          </>
        )
      }
      case 'wallets':
        return (
          profile && (
            <>
              {picked === 'saved' && <T color={c.accent}>{t('moveSaved')}</T>}
              <Wallets
                settings={(id) => {
                  if (!key.current || latest.current !== profile || busy) return
                  fail(undefined)
                  manage(id)
                  go('walletSettings')
                }}
                manage={(id, copy) => {
                  if (!key.current || latest.current !== profile || busy) return
                  fail(undefined)
                  manage(id)
                  go(copy ? 'walletCopy' : 'removeWallet')
                }}
                key={walletId(profile)}
                p={profile}
                t={t}
                busy={busy}
                unlocked={openAccess}
                create={() => go('intro')}
                run={job}
                choose={changeWallet}
              />
              {(!profile.account || profile.mainnet) && (
                <WatchPanel
                  p={profile}
                  t={t}
                  busy={busy}
                  save={(nftWatch) => update((p) => ({ ...p, nftWatch }))}
                />
              )}
            </>
          )
        )
      case 'settings':
        return (
          <>
            {title('settings')}
            {!profile && <T w={2}>{t('wallets')}</T>}
            {networkSwitch()}
            {profile && (
              <Touch
                disabled={busy}
                label={t('wallets')}
                style={{ ...row, backgroundColor: c.surface, padding: 16, borderRadius: 18 }}
                onPress={() => go('wallets')}
              >
                <Icon name="network" color={c.accent} />
                <View style={{ flex: 1, gap: 4 }}>
                  <T w={2}>{t('wallets')}</T>
                  <T color={c.accent} size={14}>
                    XRPL {networkName}
                    {profile.account ? ' · …' + profile.account.slice(-8) : ''}
                  </T>
                </View>
                <Icon name="go" />
              </Touch>
            )}
            {profile && transferLink()}
            {profile &&
              section(
                'protection',
                <>
                  {preference('appLock', !openAccess, changeLock, openAccess ? 'lockOffHelp' : 'lockOnHelp')}
                  <Touch
                    label={t('changePin')}
                    disabled={busy}
                    style={{ ...row, minHeight: 50 }}
                    onPress={() => {
                      wipe()
                      go('currentPin')
                    }}
                  >
                    <T size={15} w={1} style={{ flex: 1 }}>
                      {t('changePin')}
                    </T>
                    <Icon name="go" size={18} color={c.muted} />
                  </Touch>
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
                  {tonesAvailable && (
                    <View style={{ gap: 8, paddingVertical: 10 }}>
                      <T size={15} w={1}>
                        {t('foregroundTone')}
                      </T>
                      {toneChoice(0, t('silent'))}
                      <View style={{ flexDirection: 'row', gap: 6 }}>
                        {['Cascada', 'Latido', 'Destello'].map((name, i) => (
                          <View key={name} style={{ flex: 1, minWidth: 0 }}>
                            {toneChoice(i + 1, name)}
                          </View>
                        ))}
                      </View>
                    </View>
                  )}
                  {preference(
                    'badge',
                    !!profile.alerts?.badge,
                    (enabled) => changeAlerts('badge', enabled),
                    'badgeHelp'
                  )}
                  {!profile.mainnet &&
                    preference(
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
                  {!profile.mainnet &&
                    profile.recovery !== 'funds' &&
                    preference(
                      'quick',
                      !!profile.quickSend,
                      (enabled) => {
                        if (!enabled) return update((p) => ({ ...p, quickSend: false }))
                        const session = key.current
                        showDialog(t('quick'), t('quickWarn'), [
                          { text: t('cancel'), style: 'cancel' },
                          {
                            text: t('quick'),
                            onPress: () => {
                              if (session && key.current === session)
                                update((p) => ({ ...p, quickSend: true }))
                            },
                          },
                        ])
                      },
                      'quickWarn'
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
                {profile && (
                  <WalletColor
                    t={t}
                    busy={busy}
                    save={(walletColor) => update((p) => ({ ...p, walletColor }))}
                  />
                )}
                {preference('haptics', haptic, vibrate)}
                {preference('motion', reduced, mute, undefined, osReduced)}
              </>
            )}
            {profile && <Button alt label={t('lock')} disabled={busy} onPress={lockButton} icon="lock" />}
          </>
        )
      case 'payments':
        return (
          profile && (
            <PaymentsScreen
              top={startForm}
              p={profile}
              t={t}
              busy={busy}
              bio={biometric}
              verify={verifyAction}
              run={(fn) => {
                const session = key.current
                if (!session || profile !== latest.current) return
                job(async (active) =>
                  fn(
                    () => active() && key.current === session,
                    (next) => store(next, session, active)
                  )
                )
              }}
            />
          )
        )
      case 'trust': {
        const session = key.current
        return (
          profile &&
          session && (
            <TrustScreen
              p={profile}
              bio={biometric}
              verify={verifyAction}
              t={t}
              busy={busy}
              error={error}
              run={(fn, message) => {
                if (key.current !== session || !latest.current) return
                job((active) => fn(active, (next) => store(next, session, active), latest.current!), message)
              }}
            />
          )
        )
      }
      case 'audit':
        return profile && <ActivityScreen account={profile.account} t={t} backRef={chatBack} />
      case 'editIdentity':
        return (
          <>
            {title('editIdentity')}
            {profile && (
              <ProfileEditor
                p={profile}
                busy={busy}
                t={t}
                save={(persona, after) => update((p) => ({ ...p, persona }), after ?? (() => go('profile')))}
                choose={(pin) => {
                  chooseChat({ pin, reviewProfile: true })
                  go('chat')
                }}
              />
            )}
          </>
        )
      case 'profile':
        return (
          <>
            {canSwitch ? (
              <View style={spread}>
                <T size={28} w={2} style={{ flex: 1 }}>
                  {t('profile')}
                </T>
                <Touch
                  label={t('switchWallet')}
                  disabled={busy}
                  onPress={pickWallet}
                  style={{ backgroundColor: c.surface, borderRadius: 24 }}
                >
                  <Icon name="chevronDown" size={22} color={c.accent} />
                </Touch>
              </View>
            ) : (
              title('profile')
            )}
            {profile?.account && (
              <T color={c.accent} w={1}>
                {t(
                  profile.recovery === 'split'
                    ? 'fullWallet'
                    : profile.recovery === 'funds'
                      ? 'fundsOnly'
                      : 'legacyWallet'
                )}
              </T>
            )}
            {profile && profile.recovery !== 'funds' && (
              <Touch
                label={t('editIdentity')}
                style={{ ...row, paddingVertical: 8 }}
                onPress={() => go('editIdentity')}
              >
                <Avatar
                  account={profile.account}
                  nft={profile.persona?.nft}
                  index={profile.persona?.avatar ?? 0}
                  size={72}
                />
                <View style={{ flex: 1, gap: 5 }}>
                  <T size={22} w={2} limit={1}>
                    {profile.persona?.name || 'XAVUO'}
                  </T>
                  {!!profile.persona?.bio && (
                    <T size={14} color={c.muted} limit={2}>
                      {profile.persona.bio}
                    </T>
                  )}
                  <T color={c.accent} w={1} size={14}>
                    {t('editIdentity')}
                  </T>
                </View>
                <Icon name="go" color={c.muted} />
              </Touch>
            )}
            {profile?.account ? (
              <Button
                icon="network"
                disabled={busy}
                label={t(profile.paymentJob ? 'payCheck' : 'payTitle')}
                onPress={() => go('payments')}
              />
            ) : null}
            {profile && profile.account && profile.recovery !== 'funds' && (
              <PublicPanel
                key={walletId(profile)}
                p={profile}
                t={t}
                busy={busy}
                run={(fn) => {
                  const session = key.current
                  if (!session || !latest.current) return
                  job(
                    (active) => fn(active, (next) => store(next, session, active), latest.current!),
                    'publicError'
                  )
                }}
              />
            )}
            {profile && <ContactCode p={profile} t={t} />}
            {profile && (
              <WatchPanel
                p={profile}
                t={t}
                busy={busy}
                save={(nftWatch) => update((p) => ({ ...p, nftWatch }))}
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
            <Touch
              label={t('trustLines')}
              style={{ ...row, backgroundColor: c.surface, padding: 17, borderRadius: 18 }}
              onPress={() => {
                fail(undefined)
                go('trust')
              }}
            >
              <Icon name="network" color={c.accent} />
              <T style={{ flex: 1 }} w={2}>
                {t('trustLines')}
              </T>
              {profile?.trustJob && <T color={c.muted}>{t('pending')}</T>}
              <Icon name="go" color={c.muted} />
            </Touch>
            <Touch
              label={t('txActivity')}
              style={{ ...row, backgroundColor: c.surface, padding: 17, borderRadius: 18 }}
              onPress={() => go('audit')}
            >
              <Icon name="time" color={c.accent} />
              <T style={{ flex: 1 }} w={2}>
                {t('txActivity')}
              </T>
              <Icon name="go" color={c.muted} />
            </Touch>
          </>
        )
      case 'chat': {
        const session = key.current
        return (
          profile &&
          session && (
            <Chat
              bio={biometric}
              verify={verifyAction}
              backRef={chatBack}
              exit={back}
              onHidden={() => go('home')}
              pull={pull}
              visible={visible}
              onSeen={viewedMessages}
              p={profile}
              destination={destination}
              inbox={inbox}
              error={error}
              t={t}
              busy={busy}
              run={(task, err) => {
                const current = latest.current
                if (key.current !== session || !current) return Promise.resolve()
                return job(
                  async (active) =>
                    task(
                      active,
                      async (next, claim) => {
                        await store(next, session, active, claim)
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
            visible={visible}
            enter={enterSpace}
            busy={busy}
            exit={() => {
              configureSpace(false)
              go('home')
            }}
            run={(task, err) => {
              if (key.current !== session || !latest.current) return Promise.resolve()
              return job(
                (active) =>
                  task(active, (next, claim) => store(next, session, active, claim), latest.current!),
                err
              )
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
        if (profile && !profile.account)
          return (
            <>
              <T w={2}>{t('emptyWallets')}</T>
              <Button label={t('wallets')} onPress={() => go('wallets')} />
            </>
          )
        if (profile?.recovery === 'funds')
          return (
            <>
              {title('fundsOnly')}
              {info('fundsActive')}
              <ContactCode p={profile} t={t} />
              <Button
                icon="network"
                label={t(profile.paymentJob ? 'payCheck' : 'payTitle')}
                onPress={() => go('payments')}
              />
              <Button
                alt
                icon="lock"
                label={t('enable')}
                onPress={() => {
                  chooseChat({})
                  fail(undefined)
                  go('chat')
                }}
              />
            </>
          )
        if (profile?.mainnet && tab === 'groups')
          return (
            <>
              {title('groups')}
              {info('mainGroups')}
            </>
          )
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
                  if (busy) return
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
  const surface = unlockSurface(page, autoPrompt, biometric, timing.quick, foreground && reveal)
  if (Platform.OS === 'ios' && surface !== 'content') {
    return (
      <Colors.Provider value={themes.dark}>
        <View style={{ flex: 1, backgroundColor: themes.dark.background, justifyContent: 'center', alignItems: 'center' }}>
          <StatusBar barStyle="light-content" />
          <Mark width={88} />
          {surface === 'unlocking' && (
            <View style={{ position: 'absolute', top: '50%', marginTop: 52, left: 24, right: 24 }}>
              <T size={20} w={2} color={themes.dark.text} style={{ textAlign: 'center' }}>
                {t('unlocking')}
              </T>
            </View>
          )}
        </View>
      </Colors.Provider>
    )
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
                        <View
                          style={{
                            ...spread,
                            gap: canSwitch ? 4 : 12,
                            paddingHorizontal: canSwitch && width < 370 ? 8 : 18,
                            paddingVertical: 6,
                          }}
                        >
                          {top ? (
                            <Touch
                              label={t('about') + ' · XRPL ' + networkName}
                              disabled={busy}
                              onPress={() => settings('about')}
                              style={{ ...row, gap: 5 }}
                            >
                              <Colors.Provider
                                value={{
                                  ...palette,
                                  accent: palette === themes.light ? themes.dark.background : palette.accent,
                                }}
                              >
                                <Mark width={48 * brandScale} />
                              </Colors.Provider>
                              {/* The visible X occupies 62% of its viewBox. Align the ink of both lines. */}
                              <View style={{ transform: [{ translateY: -2.5 * brandScale }] }}>
                                <T
                                  w={2}
                                  size={24}
                                  maxFontSizeMultiplier={brandLimit}
                                  style={{ lineHeight: 26, includeFontPadding: false }}
                                  color={palette === themes.light ? themes.dark.background : palette.accent}
                                >
                                  xavuo.
                                </T>
                                <View style={{ ...row, gap: 5 }}>
                                  <View
                                    style={{
                                      width: 6,
                                      height: 6,
                                      borderRadius: 3,
                                      backgroundColor: net.seq > 0 ? palette.accent : c.muted,
                                    }}
                                  />
                                  <T
                                    color={
                                      page === 'locked'
                                        ? c.muted
                                        : networkName === 'Mainnet'
                                          ? palette.accent
                                          : toneColor(palette, 'warning')
                                    }
                                    w={2}
                                    size={12}
                                    maxFontSizeMultiplier={brandLimit}
                                    style={{ lineHeight: 15, includeFontPadding: false }}
                                  >
                                    XRPL {page === 'locked' ? '' : networkName}
                                  </T>
                                </View>
                              </View>
                            </Touch>
                          ) : (
                            <Touch label={t('back')} onPress={back} disabled={busy}>
                              <Icon name="back" />
                            </Touch>
                          )}
                          {top ? (
                            <View style={canSwitch ? { ...row, gap: 4 } : row}>
                              {page === 'home' && !!profile?.account && (
                                <View
                                  style={
                                    canSwitch
                                      ? { ...row, gap: 0, backgroundColor: c.surface, borderRadius: 24 }
                                      : row
                                  }
                                >
                                  <Touch label={t('profile')} onPress={() => go('profile')}>
                                    <SelfAvatar key={walletId(profile)} p={profile} size={38}>
                                      {profile?.persona ? (
                                        <Avatar
                                          account={profile.account}
                                          nft={profile.persona?.nft}
                                          index={profile.persona.avatar}
                                          size={38}
                                        />
                                      ) : (
                                        <Icon name="contacts" />
                                      )}
                                    </SelfAvatar>
                                  </Touch>
                                  {canSwitch && (
                                    <Touch label={t('switchWallet')} disabled={busy} onPress={pickWallet}>
                                      <Icon name="chevronDown" size={20} color={c.accent} />
                                    </Touch>
                                  )}
                                </View>
                              )}
                              <Touch label={t('settings')} onPress={() => settings('settings')}>
                                <Icon name="settings" />
                              </Touch>
                            </View>
                          ) : (
                            <View style={{ ...row, gap: 2 }}>
                              <Colors.Provider value={palette}>
                                <Mark width={36} />
                              </Colors.Provider>
                              <T size={20} color={palette.accent} w={2}>
                                xavuo.
                              </T>
                            </View>
                          )}
                        </View>
                      )}
                    {page === 'trust' ||
                    page === 'audit' ||
                    page === 'chat' ||
                    page === 'vault' ||
                    page === 'circle' ? (
                      <View style={{ flex: 1 }}>
                        <OutboxContext.Provider
                          value={{ enabled: foreground && !shield && !dialog, edit: editQueue }}
                        >
                          {screen()}
                        </OutboxContext.Provider>
                      </View>
                    ) : (
                      <ScrollView
                        ref={formScroll}
                        key={page + tab + (profile ? walletId(profile) : '')}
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
                    {page === 'home' && !!profile?.account && profile.recovery !== 'funds' && (
                      <Tabs
                        groupActivity={offers.length + groupUnread}
                        unread={directUnread}
                        tab={tab}
                        set={select}
                        t={t}
                      />
                    )}
                  </KeyboardFrame>
                  {Platform.OS === 'ios' && canGoBack && (
                    <View
                      accessible={false}
                      {...edge.panHandlers}
                      style={{ position: 'absolute', left: 0, width: 20, top: 0, bottom: 0 }}
                    />
                  )}
                  {!!dialog && !shield && <Dialog key={dialog.id} value={dialog} dismiss={dismiss} t={t} />}
                </SafeAreaView>
              </UserActivity.Provider>
            </Haptics.Provider>
          </Reduced.Provider>
        </Colors.Provider>
      </ChatStyleProvider>
    </DialogContext.Provider>
  )
}
