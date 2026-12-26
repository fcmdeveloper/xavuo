import { Artwork, NFTChoice, VerifiedAvatar } from './NFTChoice'
import { DialogContext } from './dialog'
import { shades, dark, light } from './avatars'
import { themes } from './brand'
import React, { useContext, useEffect, useRef, useState } from 'react'
import { Animated, View, Keyboard } from 'react-native'
import Svg, { Circle, Path, Ellipse, G } from 'react-native-svg'
import { Colors, Reduced, Touch, Rise, Icon } from './motion'
import { Button, Input, T, row } from './ui'
import type { Tr } from './workspace'
import type { Persona, Profile } from './core'
import { avatars, validPersona, conversations, short } from './social'

export function Avatar({
  index,
  size = 52,
  nft,
  account,
  publicToken,
}: {
  index: number
  size?: number
  nft?: string
  account?: string
  publicToken?: import('./nfts').Token
}) {
  if (publicToken) return <Artwork key={publicToken.id} token={publicToken} size={size} />
  const fallback = <SymbolIcon index={index} size={size} />
  return account && nft ? (
    <VerifiedAvatar key={account + nft} token={nft} account={account} fallback={fallback} size={size} />
  ) : (
    fallback
  )
}
function SymbolIcon({ index, size }: { index: number; size: number }) {
  const c = useContext(Colors)
  const ink = (c.background === themes.dark.background ? dark : light)[Math.floor(index / 10)] ?? c.accent,
    bg = c.surface
  index %= 10
  return (
    <Svg width={size} height={size} viewBox="0 0 64 64">
      <Circle cx="32" cy="32" r="31" fill={bg} />
      <Circle cx="32" cy="32" r="31" fill={ink} opacity={0.08} />
      <G fill={ink}>
        {index === 0 ? (
          <G>
            <Circle cx="32" cy="32" r="13" />
            <Ellipse
              cx="32"
              cy="32"
              rx="23"
              ry="7"
              transform="rotate(-32 32 32)"
              stroke={bg}
              strokeWidth={6}
              fill="none"
            />
            <Ellipse
              cx="32"
              cy="32"
              rx="23"
              ry="7"
              transform="rotate(-32 32 32)"
              stroke={ink}
              strokeWidth={2}
              fill="none"
            />
            <Circle cx="18" cy="15" r="2.3" />
          </G>
        ) : index === 1 ? (
          <G>
            <Circle cx="41" cy="21" r="7" />
            <Path d="M10 45L26 17L42 45Z" />
            <Path d="M36 45L45 29L54 45Z" opacity={0.55} />
            <Path d="M21 30L26 22L31 30L26 28Z" fill={bg} />
          </G>
        ) : index === 2 ? (
          <G>
            {Array.from({ length: 8 }, (_, i) => (
              <Ellipse
                key={i}
                cx="32"
                cy="20"
                rx="4.5"
                ry="9"
                transform={'rotate(' + 45 * i + ' 32 32)'}
                opacity={i % 2 ? 0.55 : 1}
              />
            ))}
            <Circle cx="32" cy="32" r="6" stroke={bg} strokeWidth={3} />
          </G>
        ) : index === 3 ? (
          <G>
            <Circle cx="32" cy="27" r="12" />
            {[0, 7, 14].map((y) => (
              <Path
                key={y}
                d="M12 32Q22 26 32 32T52 32"
                transform={'translate(0 ' + y + ')'}
                stroke={bg}
                strokeWidth={7}
                fill="none"
              />
            ))}
            {[0, 7, 14].map((y, i) => (
              <Path
                key={y}
                d="M13 32Q22 26 32 32T51 32"
                transform={'translate(0 ' + y + ')'}
                stroke={ink}
                strokeWidth={3}
                opacity={1 - i * 0.2}
                strokeLinecap="round"
                fill="none"
              />
            ))}
          </G>
        ) : index === 4 ? (
          <G>
            <Path d="M33 13A19 19 0 1 0 51 36A16 16 0 0 1 33 13Z" />
            <Path d="M44 13Q45 21 52 22Q45 23 44 30Q43 23 36 22Q43 21 44 13Z" />
          </G>
        ) : (
          <G>
            <Path d="M10 30L53 12L40 52L29 39L22 46L21 35L43 21L18 33Z" />
            <Path d="M24 36L45 21L29 39Z" fill={bg} />
          </G>
        )}
      </G>
    </Svg>
  )
}
export function IconChoice({
  t,
  value,
  profile = false,
  pick,
  busy,
}: {
  t: Tr
  profile?: boolean
  value?: number
  pick: (value: number) => void
  busy: boolean
}) {
  const c = useContext(Colors)
  const tint = Math.floor((value ?? 0) / 10)
  const palette = c.background === themes.dark.background ? dark : light
  return (
    <View style={{ gap: 8 }}>
      {!profile && <T w={2}>{t('gIcon')}</T>}
      <View style={{ ...row, flexWrap: 'wrap', justifyContent: 'center', gap: 4 }}>
        {avatars.map((key, i) => (
          <Touch
            key={key}
            label={t(key)}
            selected={value === i + 10 * tint}
            disabled={busy}
            onPress={() => {
              if (i + 10 * tint !== value) pick(i + 10 * tint)
            }}
            style={{
              borderWidth: 2,
              borderRadius: 26,
              borderColor: i + tint * 10 === value ? palette[tint] : 'transparent',
            }}
          >
            <Avatar index={i + 10 * tint} size={38} />
          </Touch>
        ))}
      </View>
      <View style={{ ...row, justifyContent: 'center', gap: 6, flexWrap: 'wrap' }}>
        {shades.map((key, i) => (
          <Touch
            key={key}
            label={t(key)}
            selected={i === tint}
            disabled={busy}
            onPress={() => {
              if (i !== tint || value === undefined) pick(((value ?? 0) % 10) + 10 * i)
            }}
          >
            <View
              style={{
                width: 30,
                height: 30,
                borderRadius: 15,
                backgroundColor: palette[i],
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              {i === tint && <Icon name="check" color={c.onAccent} size={18} />}
            </View>
          </Touch>
        ))}
      </View>
    </View>
  )
}
export function ProfileEditor({
  p,
  t,
  save,
  choose,
  busy,
}: {
  p: Profile
  t: Tr
  save: (value: Persona, after?: () => void) => void
  choose: (pin: string) => void
  busy: boolean
}) {
  const c = useContext(Colors),
    reduced = useContext(Reduced)
  const dialog = useContext(DialogContext)
  const [name, setName] = useState(p.persona?.name ?? ''),
    [bio, setBio] = useState(p.persona?.bio ?? ''),
    [avatar, pick] = useState(p.persona?.avatar ?? 0)
  const [nft, selectNFT] = useState(p.persona?.nft)
  const value = { name: name.trim(), bio: bio.trim(), avatar, ...(nft ? { nft } : {}) }
  const [choosing, show] = useState(false)
  const appear = useRef(new Animated.Value(1)).current
  useEffect(() => {
    if (reduced) {
      appear.setValue(1)
      return
    }
    appear.setValue(0)
    const a = Animated.spring(appear, { toValue: 1, damping: 10, stiffness: 155, useNativeDriver: true })
    a.start()
    return () => a.stop()
  }, [appear, avatar, nft, reduced])
  if (choosing)
    return (
      <Rise style={{ gap: 14 }}>
        <View style={row}>
          <Avatar account={p.account} nft={nft} index={avatar} />
          <T w={2} style={{ flex: 1 }}>
            {value.name}
          </T>
        </View>
        <T color={c.muted} size={14}>
          {t('chooseHelp')}
        </T>
        {conversations(p)
          .filter((x) => !x.hidden)
          .map(({ peer, address, name, persona, sharing }) => (
            <Touch
              key={peer.pin}
              label={name + ' · ' + t(sharing)}
              disabled={busy || sharing === 'contactBlocked'}
              onPress={() => choose(peer.pin)}
              style={{ ...row, padding: 12, borderRadius: 16, backgroundColor: c.surface }}
            >
              <Avatar
                nft={persona?.nft}
                account={address}
                index={persona?.avatar ?? parseInt(peer.pin.slice(0, 2), 16) % 6}
                size={42}
              />
              <View style={{ flex: 1, gap: 3 }}>
                <T w={2} limit={1}>
                  {name}
                </T>
                {name !== short(address) && (
                  <T color={c.muted} size={12}>
                    {short(address)}
                  </T>
                )}
                <T size={13} color={c.accent}>
                  {t(sharing)}
                </T>
              </View>
              <Icon name="go" color={c.accent} />
            </Touch>
          ))}
        <Button alt label={t('back')} onPress={() => show(false)} />
      </Rise>
    )
  return (
    <>
      <View style={{ alignItems: 'center', gap: 12 }}>
        <Animated.View
          style={{
            transform: [
              { scale: appear.interpolate({ inputRange: [0, 1], outputRange: [0.65, 1] }) },
              { rotate: appear.interpolate({ inputRange: [0, 1], outputRange: ['-18deg', '0deg'] }) },
            ],
          }}
        >
          <Avatar account={p.account} nft={nft} index={avatar} size={100} />
        </Animated.View>
        <IconChoice
          profile
          t={t}
          value={nft ? undefined : avatar}
          pick={(x) => {
            selectNFT(undefined)
            pick(x)
          }}
          busy={busy}
        />
        <NFTChoice watched={p.nftWatch ?? []} account={p.account} value={nft} t={t} onPick={selectNFT} busy={busy} />
      </View>
      <View style={{ backgroundColor: c.surface, borderRadius: 16, paddingHorizontal: 14, paddingVertical: 8 }}>
        <View style={row}>
          <Icon name="lock" color={c.accent} size={18} />
          <View style={{ flex: 1, gap: 3 }}>
            <T w={2} color={c.accent} size={15}>{t('localPrivacy')}</T>
            <T size={13} color={c.muted}>{t('localPrivacyHint')}</T>
          </View>
          <Touch
            label={t('privacyInfo')}
            onPress={() => dialog(t('privacyInfo'), t('privacyDetails'), [], 'info')}
          >
            <Icon name="info" color={c.accent} />
          </Touch>
        </View>
      </View>
      <Input
        accessibilityLabel={t('displayName')}
        placeholder={t('displayName')}
        value={name}
        onChangeText={setName}
        maxLength={32}
      />
      <Input
        accessibilityLabel={t('bio')}
        placeholder={t('bio')}
        value={bio}
        onChangeText={setBio}
        maxLength={100}
      />
      {!!p.peers?.length && (
        <Button
          label={t('saveChoose')}
          disabled={busy || !validPersona(value)}
          icon="go"
          onPress={() => {
            Keyboard.dismiss()
            save(value, () => show(true))
          }}
        />
      )}
      <Button
        alt={!!p.peers?.length}
        icon="check"
        label={t('saveProfile')}
        disabled={busy || !validPersona(value)}
        onPress={() => save(value)}
      />
    </>
  )
}
