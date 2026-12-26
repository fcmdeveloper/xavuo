import React, { useState, useEffect, useContext } from 'react'
import { View, Image, NativeModules } from 'react-native'
import Svg, { Rect, Circle } from 'react-native-svg'
import { Colors, Touch, Icon, Rise } from './motion'
import { T, row } from './ui'
import { selected } from './realms'
import { network } from './transport'
import {
  gnocchito,
  sourceAccount,
  avatarTokens,
  avatarRef,
  nftOwner,
  parseNFT,
  type Source,
  type Token,
} from './nfts'
import { avatarWallets, type WatchAddress } from './nftWatch'
import { short } from './social'
import { cachedThumbnail, thumbnailFor } from './ipfs'
import { avatarSession } from './avatarCache'
import type { Tr } from './workspace'
import { sha256 } from '@noble/hashes/sha2.js'
import { hex } from '@scure/base'
import { dark } from './avatars'
async function load(account: string, source: Source) {
  const realm = selected()
  const session = avatarSession()
  const pending = session.loading
  const key = realm + source + sourceAccount(account, source, realm)
  const job = pending.get(key)
  if (job) return job
  const request = network(
    () => selected() === realm && session === avatarSession(),
    (call, n) => avatarTokens(call, n, account, source, realm),
    true
  ).finally(() => pending.delete(key))
  pending.set(key, request)
  return request
}
export function Artwork({ token, size }: { token: Token; size: number }) {
  const [failed, fail] = useState(false)
  const session = avatarSession()
  const [media, setMedia] = useState<{ path: string; uri: string; session: typeof session }>()
  const path = token.ipfs
  const realm = selected()
  useEffect(() => {
    fail(false)
    let live = true
    if (path)
      void thumbnailFor(
        path,
        (gateway, key) => NativeModules.XavuoDevice.nftMedia(gateway, key),
        () => realm === selected()
      ).then((uri) => {
        if (live && uri && realm === selected() && session === avatarSession())
          setMedia({ path, uri, session })
      })
    return () => {
      live = false
    }
  }, [path, realm, session])
  const uri =
    token.image ??
    cachedThumbnail(path) ??
    (media && media.path === path && media.session === session ? media.uri : undefined)
  if (uri && !failed)
    return (
      <Image
        source={{ uri }}
        fadeDuration={0}
        style={{ width: size, height: size, borderRadius: size / 2 }}
        onError={() => fail(true)}
      />
    )
  const bytes = sha256(hex.decode(token.id.toLowerCase()))
  const ink = dark[bytes[0] % dark.length]
  return (
    <Svg width={size} height={size} viewBox="0 0 64 64">
      <Circle cx={32} cy={32} r={31} fill="#101820" stroke={ink} strokeWidth={2} />
      {Array.from({ length: 25 }, (_, i) => {
        const x = i % 5,
          y = Math.floor(i / 5),
          n = bytes[1 + Math.min(x, 4 - x) + 3 * y]
        return (
          <Rect
            key={i}
            x={10 + x * 9}
            y={10 + y * 9}
            width={8}
            height={8}
            rx={n % 5}
            fill={ink}
            opacity={[0.12, 0.36, 0.72, 1][n % 4]}
          />
        )
      })}
    </Svg>
  )
}
export function VerifiedAvatar({
  account,
  token,
  size,
  fallback,
}: {
  account: string
  token: string
  size: number
  fallback: React.ReactNode
}) {
  const realm = selected()
  const c = useContext(Colors)
  const scope = realm + ':' + account + ':' + token
  const session = avatarSession()
  React.useSyncExternalStore(session.disk.subscribe, session.disk.snapshot)
  const [verified, update] = useState<{ scope: string; item: Token; session: typeof session } | undefined>(
    () => {
      const item = session.verified.get(scope)
      return item ? { scope, item, session } : undefined
    }
  )
  useEffect(() => {
    const parsed = parseNFT(token)
    if (!account || !parsed) return
    let holder: string
    try {
      holder = nftOwner(account, token, realm)
    } catch {
      return
    }
    let active = true
    function check() {
      if (!parsed || selected() !== realm || session !== avatarSession()) return
      load(holder, parsed.source)
        .then((items) => {
          const item = items.find((x) => x.id === parsed.id)
          if (session !== avatarSession()) return
          session.verified.remember(scope, item)
          session.disk.record(scope, item)
          if (active) update(item ? { scope, item, session } : undefined)
        })
        .catch(() => {
          // A temporary error is not proof of a transfer. Never extend the cache on failure.
          if (active && !session.verified.get(scope)) update(undefined)
        })
    }
    check()
    const timer = setInterval(check, 90000)
    return () => {
      active = false
      clearInterval(timer)
    }
  }, [account, token, realm, scope, session])
  const item =
    verified?.scope === scope && verified.session === session ? verified.item : session.disk.get(scope)
  if (!item) return <>{fallback}</>
  const image = <Artwork key={scope} token={item} size={size} />
  if (!token.startsWith('w')) return image
  const badge = Math.max(14, Math.round(size * 0.32))
  return (
    <View style={{ width: size, height: size }}>
      {image}
      <View
        style={{
          position: 'absolute',
          right: 0,
          bottom: 0,
          width: badge,
          height: badge,
          alignItems: 'center',
          justifyContent: 'center',
          borderRadius: badge / 2,
          backgroundColor: c.surface,
        }}
      >
        <View style={{ transform: [{ rotate: '-45deg' }] }}>
          <Icon name="go" size={badge * 0.8} color={c.accent} />
        </View>
      </View>
    </View>
  )
}
type Picker = {
  account: string
  value?: string
  t: Tr
  onPick: (value?: string) => void
  busy: boolean
  watched?: WatchAddress[]
}
function TokenGrid({
  account,
  source,
  t,
  value,
  onPick,
  busy,
}: Omit<Picker, 'onPick'> & { source: Source; onPick?: Picker['onPick'] }) {
  const c = useContext(Colors)
  const [items, set] = useState<Token[] | null>(),
    [page, move] = useState(0),
    [detail, inspect] = useState<Token>()
  const realm = selected()
  const ref = (x: Token) => avatarRef(source, x.id, account, realm)
  const per = 6
  useEffect(() => {
    let live = true
    load(account, source)
      .then((list) => {
        if (live && selected() === realm) {
          set(list)
          move(Math.max(0, Math.floor(list.findIndex((x) => ref(x) === value) / per)))
        }
      })
      .catch(() => {
        if (live) set(null)
      })
    return () => {
      live = false
    }
  }, [source, account, realm])
  if (!items?.length)
    return <T color={c.muted}>{t(items === null ? 'readFailure' : items ? 'nftEmpty' : 'wait')}</T>
  const pages = Math.ceil(items.length / per)
  return (
    <Rise style={{ gap: 8 }}>
      {source === 'g' && (
        <>
          <T w={2}>Gnocchito · {items.length} NFT</T>
          <T select size={12} color={c.muted}>
            {gnocchito}
          </T>
          <T size={13}>{t('galleryRights')}</T>
        </>
      )}
      <T size={13} color={c.muted}>
        {t('nftHint')}
      </T>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {items.slice(page * per, (page + 1) * per).map((x) => {
          const chosen = onPick ? value === ref(x) : detail?.id === x.id
          return (
            <View key={x.id} style={{ width: '33.33%' }}>
              <Touch
                label={'NFT ' + x.id}
                selected={chosen}
                disabled={busy}
                onPress={() => (onPick ? onPick(ref(x)) : inspect(x))}
                style={{
                  gap: 5,
                  paddingVertical: 8,
                  borderRadius: 15,
                  backgroundColor: chosen ? c.accent + '26' : 'transparent',
                }}
              >
                <Artwork token={x} size={64} />
                <T size={13}>…{x.id.slice(-7)}</T>
              </Touch>
            </View>
          )
        })}
      </View>
      {pages > 1 && (
        <View style={{ ...row, justifyContent: 'space-around' }}>
          <Touch
            label={t('back')}
            disabled={!page}
            onPress={() => {
              move(page - 1)
              inspect(undefined)
            }}
          >
            <Icon name="back" color={c.accent} />
          </Touch>
          <T w={2}>
            {page + 1} / {pages}
          </T>
          <Touch
            label={t('next')}
            disabled={page >= pages - 1}
            onPress={() => {
              move(page + 1)
              inspect(undefined)
            }}
          >
            <Icon name="go" color={c.accent} />
          </Touch>
        </View>
      )}
      {detail && (
        <View style={{ alignItems: 'center', gap: 8 }}>
          <Artwork token={detail} size={156} />
          <T size={12} select>
            {detail.id}
          </T>
        </View>
      )}
    </Rise>
  )
}
export function GnocchitoGallery({ t }: { t: Tr }) {
  const [show, toggle] = useState(false),
    c = useContext(Colors)
  return (
    <>
      <Touch label="Gnocchito" selected={show} style={row} onPress={() => toggle(!show)}>
        <Icon name="star" color={c.accent} />
        <T w={2} color={c.accent} style={{ flex: 1 }}>
          {t('nftGallery')} · Gnocchito
        </T>
        <Icon name={show ? 'close' : 'go'} />
      </Touch>
      {show && <TokenGrid source="g" account="" t={t} busy={false} />}
    </>
  )
}
export function NFTChoice(props: Picker) {
  const { account, t, value, busy, onPick, watched } = props
  const c = useContext(Colors)
  const [source, open] = useState<Source>()
  const [picked, pick] = useState<string>()
  const realm = selected()
  const parsed = parseNFT(value)
  const external = parsed?.source === 'w' && parsed.network === realm ? parsed.address : undefined
  const wallets = avatarWallets(watched ?? [], realm, account)
  const address = [picked, external, wallets[0]].find((a): a is string => !!a && wallets.includes(a))
  // The public AccountSet picker has no watch list and accepts only recognised sources.
  const tabs: Source[] = watched ? ['p', 'g', 'w'] : realm === 'Mainnet' ? ['p', 'g'] : ['p']
  return (
    <View style={{ gap: 10, width: '100%' }}>
      <View style={{ ...row, gap: 3, padding: 4, borderRadius: 18, backgroundColor: c.surface }}>
        {tabs.map((s) => {
          const label = s === 'p' ? t('nftOwn') : s === 'w' ? t('nftOthers') : t('nftGalleries')
          const active = s === source
          return (
            <View key={s} style={{ flex: 1 }}>
              <Touch
                label={label}
                selected={active}
                disabled={busy}
                onPress={() => open(active ? undefined : s)}
                style={{
                  paddingVertical: 6,
                  paddingHorizontal: 3,
                  borderRadius: 14,
                  backgroundColor: active ? c.accent + '24' : 'transparent',
                }}
              >
                <T size={14} w={2} color={active ? c.accent : c.text} style={{ textAlign: 'center' }}>
                  {label}
                </T>
              </Touch>
            </View>
          )
        })}
      </View>
      {source === 'w' &&
        watched &&
        (!address ? (
          <T size={14} color={c.muted}>
            {t('nftAddWatched')}
          </T>
        ) : (
          <Rise style={{ gap: 10 }}>
            {wallets.length > 1 && (
              <View style={{ ...row, flexWrap: 'wrap', gap: 6 }}>
                {wallets.map((a) => (
                  <Touch
                    key={a}
                    label={a}
                    selected={address === a}
                    disabled={busy}
                    onPress={() => pick(a)}
                    style={{
                      paddingHorizontal: 10,
                      borderRadius: 15,
                      borderWidth: 1,
                      borderColor: address === a ? c.accent : c.surface,
                    }}
                  >
                    <T size={13} color={address === a ? c.accent : c.text} w={1}>
                      {short(a)}
                    </T>
                  </Touch>
                ))}
              </View>
            )}
            <T w={2} size={14}>
              {t('externalNFT')} · {realm}
            </T>
            <T select size={13} color={c.muted}>
              {address}
            </T>
            <T size={13}>{t('externalUse')}</T>
            <TokenGrid key={realm + address} {...props} account={address} source="w" />
          </Rise>
        ))}
      {source === 'g' && realm === 'Testnet' && (
        <T size={14} color={c.muted}>
          {t('noNftGalleries')}
        </T>
      )}
      {(source === 'p' || (source === 'g' && realm === 'Mainnet')) && (
        <TokenGrid key={realm + account + source} {...props} source={source} />
      )}
      {parsed && (
        <>
          <T select size={12} color={c.muted}>
            {external
              ? t('externalNFT') + ' · ' + short(external)
              : parsed.source === 'g'
                ? 'Gnocchito'
                : t('nftOwn')}
            {' · …'}
            {parsed.id.slice(-8)}
          </T>
          <Touch label={t('nftClear')} disabled={busy} onPress={() => onPick()}>
            <T color={c.accent}>{t('nftClear')}</T>
          </Touch>
        </>
      )}
    </View>
  )
}
