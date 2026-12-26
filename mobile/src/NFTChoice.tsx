import React, { useState, useEffect, useContext } from 'react'
import { View, Image } from 'react-native'
import Svg, { Rect, Circle } from 'react-native-svg'
import { Colors, Touch, Icon, Rise } from './motion'
import { T, row } from './ui'
import { selected } from './realms'
import { network } from './transport'
import { gallery, nftOwner, readNFTs, type Token } from './nfts'
import type { Tr } from './workspace'
import { sha256 } from '@noble/hashes/sha2.js'
import { hex } from '@scure/base'
import { dark } from './avatars'
const pending = new Map<string, Promise<Token[]>>()
function load(account: string) {
  const key = selected() + '.' + account
  const job = pending.get(key)
  if (job) return job
  const request = network(
    () => true,
    (call, n) => readNFTs(call, account, n),
    true
  ).finally(() => pending.delete(key))
  pending.set(key, request)
  return request
}
export function Artwork({ token, size }: { token: Token; size: number }) {
  const [failed, fail] = useState(false)
  if (token.image && !failed)
    return (
      <Image
        source={{ uri: token.image }}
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
  const address = nftOwner(account, token)
  const [owned, update] = useState<Token>()
  useEffect(() => {
    let active = true
    function check() {
      if (address)
        load(address)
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
  }, [address, token])
  return owned && owned.id === token.slice(1) ? (
    <Artwork key={owned.id} token={owned} size={size} />
  ) : (
    <>{fallback}</>
  )
}
export function NFTChoice({
  account,
  value,
  t,
  onPick,
  busy,
}: {
  account: string
  value?: string
  t: Tr
  onPick: (value?: string) => void
  busy: boolean
}) {
  const c = useContext(Colors)
  const [source, open] = useState<'p' | 'g'>(),
    [items, set] = useState<Token[]>(),
    [error, fail] = useState(false),
    [limit, more] = useState(6)
  useEffect(() => {
    let active = true
    set(undefined)
    fail(false)
    more(6)
    if (source)
      load(source === 'p' ? account : gallery)
        .then((list) => {
          if (active) set(list)
        })
        .catch(() => {
          if (active) fail(true)
        })
    return () => {
      active = false
    }
  }, [source, account])
  return (
    <View style={{ gap: 8, width: '100%' }}>
      <View style={{ ...row, justifyContent: 'space-evenly' }}>
        {(['p', 'g'] as const).map((s) =>
          s === 'g' && !gallery ? null : (
            <Touch
              key={s}
              label={t(s === 'p' ? 'nftOwn' : 'nftGallery')}
              selected={source === s}
              onPress={() => open(s === source ? undefined : s)}
              style={row}
            >
              <Icon name="star" color={c.accent} />
              <T w={2} color={c.accent}>
                {t(s === 'p' ? 'nftOwn' : 'nftGallery')}
              </T>
            </Touch>
          )
        )}
      </View>
      {source && (
        <Rise style={{ gap: 8 }}>
          {error || !items || !items.length ? (
            <T style={{ textAlign: 'center' }} color={c.muted}>
              {t(error ? 'readFailure' : items ? 'nftEmpty' : 'wait')}
            </T>
          ) : (
            <>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
                {items.slice(0, limit).map((x) => (
                  <View key={x.id} style={{ width: '33.33%' }}>
                    <Touch
                      disabled={busy}
                      label={'NFT ' + x.id}
                      selected={value === source + x.id}
                      onPress={() => onPick(source + x.id)}
                      style={{
                        gap: 5,
                        paddingVertical: 8,
                        borderRadius: 15,
                        backgroundColor: value === source + x.id ? c.accent + '26' : 'transparent',
                      }}
                    >
                      <Artwork token={x} size={64} />
                      <T size={13}>…{x.id.slice(-7)}</T>
                    </Touch>
                  </View>
                ))}
              </View>
              {limit < items.length && (
                <Touch label={t('nftMore')} onPress={() => more(limit + 6)}>
                  <T color={c.accent}>{t('nftMore')}</T>
                </Touch>
              )}
              <T size={13} color={c.muted}>
                {t('nftHint')}
              </T>
            </>
          )}
        </Rise>
      )}
      {value && (
        <>
          <T select size={12} color={c.muted}>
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
