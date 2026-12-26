import { Authorization, type Verify } from './Authorization'
import { financialKey } from './core.ts'
import React, { useContext, useEffect, useState, useRef } from 'react'
import { View, ScrollView, Keyboard, RefreshControl } from 'react-native'
import { DialogContext, toneColor } from './dialog'
import { Colors, Touch, Icon } from './motion'
import { Button, Input, T, row, spread } from './ui'
import { xrp } from './wallet'
import {
  rlusd,
  currencyName,
  trustLimit,
  trustLines,
  quoteLine,
  openLine,
  checkLine,
  canClose,
  zeroBalance,
  type Quote,
  type Line,
} from './trust'
import { network, type Save, type Active } from './transport'
import type { Profile } from './core'
import type { Tr } from './workspace'
import type { Key } from './i18n'

export function TrustScreen({
  p,
  t,
  busy,
  bio,
  verify,
  run,
  error,
}: {
  p: Profile
  t: Tr
  busy: boolean
  bio: boolean
  verify: Verify
  error?: Key
  run: (fn: (active: Active, save: Save, p: Profile) => Promise<void>, error: Key) => void
}) {
  const c = useContext(Colors),
    show = useContext(DialogContext)
  const [lines, setLines] = useState<Line[]>()
  const [refresh, tick] = useState(0)
  const [failed, fail] = useState(false)
  const [reading, read] = useState(false)
  const [mode, choose] = useState<'rlusd' | 'custom'>()
  const [issuer, who] = useState(''),
    [currency, asset] = useState(''),
    [limit, amount] = useState('')
  const [notice, report] = useState<Key>()
  const [closing, setClosing] = useState<Quote>()
  const pending = p.trustJob
  const locked =
    !!p.publicJob ||
    !!p.paymentJob ||
    !financialKey(p) ||
    !!p.pending ||
    !!p.groupQueue?.length ||
    !!p.vaultJob
  const blocked = busy || locked || !!pending || reading || !lines || failed
  const checks = useRef(0)
  const mounted = useRef(false)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  useEffect(() => {
    let alive = true
    read(true)
    fail(false)
    trustLines(p.account, () => alive)
      .then((l) => {
        if (alive) setLines(l)
      })
      .catch(() => {
        if (alive) fail(true)
      })
      .finally(() => {
        if (alive) read(false)
      })
    return () => {
      alive = false
    }
  }, [p.account, refresh])
  function check() {
    run(async (active, save, current) => {
      if (!current.trustJob) return
      const result = await network(active, (call, n, range) => checkLine(call, current, n, range.low), true)
      if (!active()) return
      if (result !== 'pending') await save({ ...current, trustJob: undefined })
      if (active()) {
        report(result)
        if (result !== 'pending') tick((v) => v + 1)
      }
    }, 'readFailure')
  }
  useEffect(() => {
    if (!pending) {
      checks.current = 0
      return
    }
    if (busy || checks.current >= 12) return
    const timer = setTimeout(() => {
      checks.current++
      check()
    }, 5500)
    return () => clearTimeout(timer)
  }, [pending?.hash, busy])
  function reviewClose(line: Line) {
    if (p.mainnet || blocked || !canClose(line)) return
    report(undefined)
    run(async (active, _, current) => {
      if (current.mainnet || current.account !== p.account) return
      const quote = await network(
        active,
        (call, n) =>
          quoteLine(
            call,
            current.account,
            {
              currency: line.currency,
              issuer: line.account,
              value: '0',
            },
            n,
            line.limit
          ),
        true
      )
      if (active() && mounted.current) setClosing(quote)
    }, 'trustError')
  }
  function review() {
    Keyboard.dismiss()
    report(undefined)
    let value
    try {
      value = trustLimit(
        p.account,
        mode === 'rlusd' ? rlusd.issuer : issuer.trim(),
        mode === 'rlusd' ? 'RLUSD' : currency.trim(),
        limit.trim().replace(',', '.')
      )
    } catch {
      return report('badLine')
    }
    if (lines?.some((l) => l.account === value.issuer && l.currency === value.currency))
      return report('lineExists')
    const requested = value
    run(async (active, _, current) => {
      const q = await network(active, (call, n) => quoteLine(call, current.account, requested, n), true)
      if (!active() || !mounted.current) return
      const official = requested.issuer === rlusd.issuer && requested.currency === rlusd.currency
      const message = [
        'XRPL Testnet · TrustSet',
        t('txAccount') + '\n' + q.account,
        t('lineIssuer') + '\n' + requested.issuer,
        t('lineLimit') + ' · ' + requested.value + ' ' + currencyName(requested.currency),
        t('txFee') + ' · ' + q.fee + ' drops',
        t('lineReserve') + ' · ' + xrp(BigInt(q.reserve)),
        !official && t('customRisk'),
        t('lineWarning'),
      ]
        .filter(Boolean)
        .join('\n\n')
      show(t('openLine'), message, [
        { text: t('cancel'), style: 'cancel' },
        {
          text: t('signLine'),
          onPress: () => {
            if (!mounted.current) return
            run(async (live, save, latest) => {
              await openLine(latest, q, live, save)
              if (live()) {
                choose(undefined)
                amount('')
                report(undefined)
              }
            }, 'trustError')
          },
        },
      ])
    }, 'trustError')
  }
  const card = { padding: 16, borderRadius: 20, gap: 10, backgroundColor: c.surface }
  const known = (l: Line) => l.currency === rlusd.currency && l.account === rlusd.issuer
  if (closing && !p.mainnet && !pending)
    return (
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 14, padding: 18 }}>
        <T size={24} w={2}>
          {t('closeLine')}
        </T>
        <View style={card}>
          <T w={2}>XRPL Testnet · {currencyName(closing.limit.currency)}</T>
          <T color={c.muted}>{t('txAccount')}</T>
          <T select>{closing.account}</T>
          <T color={c.muted}>{t('lineIssuer')}</T>
          <T select>{closing.limit.issuer}</T>
          <T w={2}>
            {t('lineLimit')} · {closing.closing} → 0
          </T>
          <T>
            {t('txFee')} · {closing.fee} drops
          </T>
          <T color={toneColor(c, 'warning')}>{t('lineCloseHelp')}</T>
          {!!error && <T color={toneColor(c, 'danger')}>{t(error)}</T>}
          <Authorization
            destructive
            t={t}
            label={t('closeLine')}
            bio={bio}
            busy={busy}
            disabled={locked || reading || failed}
            run={(code) =>
              run(async (active, save, current) => {
                await openLine(current, closing, active, save, async () => {
                  const ok = await verify(code)
                  return ok && active() && mounted.current
                })
                if (active() && mounted.current) setClosing(undefined)
              }, 'trustError')
            }
          />
          <Button alt label={t('cancel')} disabled={busy} onPress={() => setClosing(undefined)} />
        </View>
      </ScrollView>
    )
  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ gap: 14, padding: 18 }}
      refreshControl={
        <RefreshControl refreshing={reading} tintColor={c.accent} onRefresh={() => tick((v) => v + 1)} />
      }
    >
      <T size={24} w={2}>
        {t('trustLines')}
      </T>
      <T color={c.muted} size={14}>
        XRPL {p.mainnet ? 'Mainnet' : 'Testnet'}
      </T>
      {failed && <T color={toneColor(c, 'warning')}>{t('readFailure')}</T>}
      {pending ? (
        <View style={card}>
          <T w={2}>TrustSet · {t('pending')}</T>
          <T select size={13}>
            {pending.hash}
          </T>
          <Button alt label={t('checkLine')} disabled={busy} onPress={check} />
        </View>
      ) : locked ? (
        <T color={c.muted}>{t('lineLocked')}</T>
      ) : null}
      {(error || notice) && (
        <T
          color={
            (notice === 'valid' || notice === 'lineClosed') && !error ? c.accent : toneColor(c, 'warning')
          }
        >
          {t(error ?? notice!)}
        </T>
      )}
      {!p.mainnet && !pending && !mode && (
        <View style={{ gap: 8 }}>
          {!lines?.some(known) && (
            <Button
              label={t('addRlusd')}
              icon="plus"
              disabled={blocked}
              onPress={() => {
                report(undefined)
                choose('rlusd')
              }}
            />
          )}
          <Button
            alt
            label={t('otherLine')}
            disabled={blocked}
            icon="plus"
            onPress={() => {
              report(undefined)
              choose('custom')
            }}
          />
        </View>
      )}
      {mode && (
        <View style={{ gap: 12 }}>
          <View style={spread}>
            <T w={2}>{mode === 'rlusd' ? 'RLUSD · Ripple USD' : t('otherLine')}</T>
            <Touch
              disabled={busy}
              label={t('cancel')}
              onPress={() => {
                choose(undefined)
                amount('')
                report(undefined)
              }}
            >
              <Icon name="close" />
            </Touch>
          </View>
          {mode === 'rlusd' ? (
            <View style={card}>
              <T size={13} color={c.muted}>
                {t('lineIssuer')}
              </T>
              <T select>{rlusd.issuer}</T>
            </View>
          ) : (
            <>
              <Input
                value={currency}
                onChangeText={(v) => asset(v.toUpperCase())}
                placeholder={t('lineAsset')}
                accessibilityLabel={t('lineAsset')}
                maxLength={20}
                autoCorrect={false}
                autoCapitalize="characters"
              />
              <Input
                value={issuer}
                onChangeText={who}
                placeholder={t('lineIssuer')}
                accessibilityLabel={t('lineIssuer')}
                autoCapitalize="none"
                autoCorrect={false}
              />
            </>
          )}
          <View style={row}>
            <T style={{ flex: 1 }} w={2}>
              {t('lineLimit')}
            </T>
            <Touch label={t('lineLimit')} onPress={() => show(t('lineLimit'), t('lineHelp'), [], 'info')}>
              <Icon name="info" color={c.accent} />
            </Touch>
          </View>
          <Input
            outlined
            accessibilityLabel={t('lineLimit')}
            value={limit}
            keyboardType="decimal-pad"
            placeholder={t('lineLimit')}
            onChangeText={amount}
            maxLength={19}
          />
          <Button label={t('reviewLine')} disabled={blocked || !limit} onPress={review} />
        </View>
      )}
      {lines?.length === 0 && !mode && !pending && <T color={c.muted}>{t('noLines')}</T>}
      {lines?.map((l) => (
        <View key={l.currency + l.account} style={card}>
          <View style={spread}>
            <T w={2} size={18} style={{ flex: 1 }}>
              {currencyName(l.currency)}
            </T>
            {known(l) ? (
              <T color={c.accent}>Ripple USD</T>
            ) : (
              <T color={toneColor(c, 'warning')}>{t('otherIssuer')}</T>
            )}
          </View>
          <T color={c.muted} size={13}>
            {t('lineIssuer')}
          </T>
          <T select size={14}>
            {l.account}
          </T>
          <T>
            {t('balance')} · {l.balance}
          </T>
          <T>
            {t('lineLimit')} · {l.limit}
          </T>
          {(l.freeze || l.freeze_peer) && <T color={toneColor(c, 'danger')}>{t('lineFrozen')}</T>}
          {!p.mainnet &&
            !pending &&
            !mode &&
            (canClose(l) ? (
              <Button
                alt
                destructive
                label={t('closeLine')}
                disabled={blocked}
                onPress={() => reviewClose(l)}
              />
            ) : !zeroBalance(l.balance) ? (
              <T size={13} color={c.muted}>
                {t('lineHasFunds')}
              </T>
            ) : zeroBalance(l.limit) ? (
              <T size={13} color={c.muted}>
                {t('lineZero')}
              </T>
            ) : null)}
          {l.no_ripple && (
            <T color={c.muted} size={13}>
              No Ripple
            </T>
          )}
        </View>
      ))}
    </ScrollView>
  )
}
