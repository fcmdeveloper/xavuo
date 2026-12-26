import React, { useState, useEffect, useContext } from 'react'
import { View, Image, NativeModules } from 'react-native'
import Svg, { Rect, Circle } from 'react-native-svg'
import { Colors, Touch, Icon, Rise } from './motion'
import { T, row } from './ui'
import { selected } from './realms'
import { network } from './transport'
import { gnocchito, sourceAccount, avatarTokens, type Source, type Token } from './nfts'
import { thumbnailFor } from './ipfs'
import type { Tr } from './workspace'
import { sha256 } from '@noble/hashes/sha2.js'
import { hex } from '@scure/base'
import { dark } from './avatars'
const pending = new Map<string, Promise<Token[]>>()
async function load(account: string, source: Source) {
  const realm = selected()
  const key = realm + source + sourceAccount(account, source, realm)
  const job = pending.get(key)
  if (job) return job
  const request = network(
    () => selected() === realm,
    (call, n) => avatarTokens(call, n, account, source, realm),
    true
  ).finally(() => pending.delete(key))
  pending.set(key, request)
  return request
}
export function Artwork({ token, size }: { token: Token; size: number }) {
  const [failed, fail] = useState(false)
  const [media, setMedia] = useState<{ path: string; uri: string }>()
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
        if (live && uri && realm === selected()) setMedia({ path, uri })
      })
    return () => {
      live = false
    }
  }, [path, realm])
  const uri = token.image ?? (media && media.path === path ? media.uri : undefined)
  if (uri && !failed)
    return (
      <Image
        source={{ uri }}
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
  const source = token[0] as Source,
    realm = selected()
  const [owned, update] = useState<Token>()
  useEffect(() => {
    let active = true
    function check() {
      if (account && (source === 'p' || realm === 'Mainnet'))
        load(account, source)
          .then((items) => {
            if (active) update(items.find((x) => x.id === token.slice(1)))
          })
          .catch(() => {
            if (active) update(undefined)
          })
    }
    check()
    const timer = setInterval(check, 90000)
    return () => {
      active = false
      clearInterval(timer)
    }
  }, [account, token, realm, source])
  return owned && owned.id === token.slice(1) ? (
    <Artwork key={owned.id} token={owned} size={size} />
  ) : (
    <>{fallback}</>
  )
}
type Picker = { account: string; value?: string; t: Tr; onPick: (value?: string) => void; busy: boolean }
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
  const per = 6
  useEffect(() => {
    let live = true
    load(account, source)
      .then((list) => {
        if (live && selected() === realm) {
          set(list)
          move(Math.max(0, Math.floor(list.findIndex((x) => source + x.id === value) / per)))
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
          const chosen = onPick ? value === source + x.id : detail?.id === x.id
          return (
            <View key={x.id} style={{ width: '33.33%' }}>
              <Touch
                label={'NFT ' + x.id}
                selected={chosen}
                disabled={busy}
                onPress={() => (onPick ? onPick(source + x.id) : inspect(x))}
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
  const { account, t, value, busy, onPick } = props
  const c = useContext(Colors)
  const [source, open] = useState<Source>()
  const realm = selected()
  return (
    <View style={{ gap: 8, width: '100%' }}>
      <View style={{ ...row, justifyContent: 'space-evenly' }}>
        {(['p', 'g'] as const).map((s) => {
          if (s === 'g' && realm !== 'Mainnet') return null
          const label = s === 'p' ? t('nftOwn') : 'Gnocchito'
          return (
            <Touch
              key={s}
              label={label}
              selected={source === s}
              onPress={() => open(s === source ? undefined : s)}
              style={{
                ...row,
                paddingHorizontal: 8,
                borderRadius: 14,
                backgroundColor: source === s ? c.accent + '24' : 'transparent',
              }}
            >
              <Icon name="star" color={c.accent} size={17} />
              <T w={2} color={c.accent}>
                {label}
              </T>
            </Touch>
          )
        })}
      </View>
      {source && <TokenGrid key={realm + account + source} {...props} source={source} />}
      {value && (
        <>
          <T select size={12} color={c.muted}>
            {value[0] === 'g' ? 'Gnocchito · ' : ''}
            {value.slice(1)}
          </T>
          <Touch label={t('nftClear')} disabled={busy} onPress={() => onPick()}>
            <T color={c.accent}>{t('nftClear')}</T>
          </Touch>
        </>
      )}
    </View>
  )
}
