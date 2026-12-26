import React, { useContext, useEffect, useState } from 'react'
import { Keyboard, ScrollView, View } from 'react-native'
import { T, Button, Input, row, spread } from './ui'
import { Icon, Colors, Touch, Rise } from './motion'
import { DialogContext, toneColor } from './dialog'
import { Authorization, type Verify } from './Authorization'
import {
  isDirect,
  type DirectLetter,
  type Invoice,
  type Bill,
  invoicePayload,
  invoiceState,
  periods,
  rippleNow,
} from './invoices'
import type { Peer, Profile } from './core'
import type { Tr } from './workspace'
import type { Key } from './i18n'
import { amount, PaymentError, type Review } from './payments'
import { InsufficientFunds, HighFee, xrp } from './cost'
import { rlusd } from './trust'
import { entropy } from './device'
import {
  send,
  reviewPayment,
  submitPayment,
  checkPayment,
  checkInvoice,
  type Save,
  type Active,
} from './transport'

const date = (n: number) => new Date((n + 946684800) * 1000).toLocaleString()
const durations = ['billMinute', 'billHour', 'billDay', 'billWeek'] as const
type Props = {
  p: Profile
  peer: Peer
  x?: Bill
  payment?: DirectLetter
  busy: boolean
  bio: boolean
  verify: Verify
  t: Tr
  exit: () => void
  price: string
  run: (task: (active: Active, save: Save, current: Profile) => Promise<void>, err: Key) => Promise<void>
}
export function useInvoiceClock(enabled: boolean) {
  const [now, set] = useState(rippleNow)
  useEffect(() => {
    if (!enabled) return
    set(rippleNow())
    const timer = setInterval(() => set(rippleNow()), 5000)
    return () => clearInterval(timer)
  }, [enabled])
  return now
}
export function InvoiceScreen({ p, peer, x, payment, busy, bio, verify, t, exit, price, run }: Props) {
  const c = useContext(Colors),
    dialog = useContext(DialogContext)
  const [unit, pick] = useState<Invoice['unit']>('XRP'),
    [value, edit] = useState(''),
    [note, write] = useState(''),
    [ttl, expire] = useState<number>(86400)
  const [error, fail] = useState<Key>(),
    [info, say] = useState<Key>(),
    [review, setReview] = useState<Review>(),
    [poll, tick] = useState(0)
  const now = useInvoiceClock(!!x)
  const address = peer.card.account,
    ref = x?.hash
  const [direct, setDirect] = useState(false)
  const [sent, track] = useState<string>()
  const job = !x && !payment && p.paymentJob?.directTo === address ? p.paymentJob : undefined
  const last = sent
    ? p.letters?.find((l) => l.hash === sent && l.to === address && l.from === p.account)
    : undefined
  const paid = payment ?? (last && isDirect(last) ? last : undefined)
  const proof = ref ? p.settled?.[ref] : undefined
  const waiting = !!job || (!!ref && p.paymentJob?.invoice === ref)
  useEffect(() => {
    if (job) track(job.hash)
  }, [job?.hash])
  const state = x ? invoiceState(p, x, now) : undefined
  const blocked = p.blocked?.includes(address) || !p.peers?.some((v) => v.pin === peer.pin)
  const payable = x?.to === p.account && !blocked && !proof && !waiting && state !== 'billExpired'
  const scroll = React.useRef<React.ComponentRef<typeof ScrollView>>(null)
  useEffect(() => {
    if (!error && !info && (review?.direct || paid || job)) {
      const task = requestAnimationFrame(() => scroll.current?.scrollTo({ y: 0, animated: false }))
      return () => cancelAnimationFrame(task)
    }
    if (error || info || review) {
      const task = requestAnimationFrame(() => scroll.current?.scrollToEnd({ animated: false }))
      return () => cancelAnimationFrame(task)
    }
  }, [error, info, review, paid?.hash, job?.hash])
  const card = { backgroundColor: c.surface, padding: 18, borderRadius: 20, gap: 12 }
  const line = (name: Key, body: string) => (
    <View style={{ gap: 4 }}>
      <T size={13} color={c.muted}>
        {t(name)}
      </T>
      <T size={15} select>
        {body}
      </T>
    </View>
  )
  function perform(task: (active: Active, save: Save, current: Profile) => Promise<void>) {
    Keyboard.dismiss()
    void run(async (active, save, current) => {
      fail(undefined)
      say(undefined)
      try {
        if (current.mainnet || current.account !== p.account) throw new PaymentError('payChanged')
        await task(active, save, current)
      } catch (e) {
        if (active()) {
          setReview(undefined)
          fail(
            e instanceof PaymentError
              ? e.reason
              : e instanceof InsufficientFunds
                ? 'lowFunds'
                : e instanceof HighFee
                  ? 'highFee'
                  : 'payNetwork'
          )
        }
      }
    }, 'payNetwork')
  }
  function refresh() {
    if (!ref && !job) return
    perform(async (active, save, current) => {
      if (job) {
        if (current.paymentJob?.hash !== job.hash) return
        const result = await checkPayment(current, active, save)
        if (active() && result === 'pending') tick((n) => n + 1)
        if (active() && (result === 'failed' || result === 'expired')) {
          track(undefined)
          fail(result === 'expired' ? 'payExpired' : 'payFail')
        }
        return
      }
      if (!ref) return
      if (current.paymentJob?.invoice === ref) {
        const result = await checkPayment(current, active, save)
        if (active() && result === 'pending') tick((n) => n + 1)
      } else {
        await checkInvoice(current, ref, active, save)
        if (active()) say('billCurrent')
      }
    })
  }
  useEffect(() => {
    if (!waiting || busy || error || poll >= 6) return
    const timer = setTimeout(refresh, 3200)
    return () => clearTimeout(timer)
  }, [waiting, busy, error, poll, p.paymentJob])
  const choice = (text: string, on: boolean, press: () => void) => (
    <Touch
      key={text}
      label={text}
      selected={on}
      disabled={busy}
      onPress={press}
      style={{
        flexGrow: 1,
        paddingHorizontal: 12,
        minHeight: 46,
        borderRadius: 14,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: on ? c.accent : c.background,
      }}
    >
      <T w={2} size={15} color={on ? c.onAccent : c.text}>
        {text}
      </T>
    </Touch>
  )
  function create() {
    Keyboard.dismiss()
    let event: Invoice
    try {
      const input = value.trim().replace(',', '.')
      if (!/^\d{1,12}(\.\d{1,6})?$/.test(input)) throw Error()
      const canonical = amount(input, true)
      amount(canonical, unit === 'RLUSD')
      event = { kind: 'invoice', value: canonical, unit, ttl, note: note.trim() }
    } catch {
      return fail('billPrecision')
    }
    try {
      invoicePayload(event)
    } catch {
      return fail('billNoteInvalid')
    }
    if (direct) {
      perform(async (active, _, current) => {
        const q = await reviewPayment(
          current,
          {
            kind: 'payment',
            to: address,
            pin: peer.pin,
            value: event.value,
            unit: event.unit,
            note: event.note,
          },
          active
        )
        if (active()) setReview(q)
      })
      return
    }
    dialog(
      t('billSend'),
      [
        event.value + ' ' + unit,
        event.note,
        t('billFor') + ' · ' + address,
        t('billDuration') + ' · ' + t(durations[periods.findIndex((v) => v === ttl)]),
        t('billTerms'),
        price,
      ]
        .filter(Boolean)
        .join('\n\n'),
      [
        { text: t('cancel'), style: 'cancel' },
        {
          text: t('billSend'),
          onPress: () =>
            perform(async (active, save, current) => {
              if (current.blocked?.includes(address) || !current.peers?.some((v) => v.pin === peer.pin))
                throw new PaymentError('payInvalid')
              await send(current, peer, event, entropy, active, save)
              if (active()) exit()
            }),
        },
      ],
      'info'
    )
  }
  const title =
    proof || paid
      ? 'billReceipt'
      : job
        ? 'billProcessing'
        : review && (payable || review.direct)
          ? 'billReview'
          : x
            ? 'billTitle'
            : 'chatPayments'
  const transfer = review?.direct
  function changeMode(next: boolean) {
    if (next === direct) return
    setDirect(next)
    fail(undefined)
    say(undefined)
    Keyboard.dismiss()
  }
  const issued = (x?.event.unit ?? unit) === 'RLUSD'
  if (p.mainnet || peer.card.mainnet) return null
  return (
    <ScrollView
      ref={scroll}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ padding: 20, gap: 16, paddingBottom: 48 }}
    >
      <View style={spread}>
        <Touch
          label={t('back')}
          disabled={busy}
          onPress={() => (review ? setReview(undefined) : exit())}
          style={row}
        >
          <Icon name="back" color={c.accent} />
          <T color={c.accent} w={1}>
            {t(review?.direct ? 'chatPayments' : review ? 'billTitle' : 'direct')}
          </T>
        </Touch>
        <T color={c.muted} size={14}>
          XRPL Testnet
        </T>
      </View>
      <T w={2} size={26}>
        {t(title)}
      </T>
      {paid ? (
        <Rise style={card}>
          <View style={row}>
            <Icon name="doubleCheck" color={c.accent} />
            <T w={2} color={c.accent}>
              {t(paid.from === p.account ? 'directSent' : 'directReceived')}
            </T>
          </View>
          <T size={28} w={2}>
            {paid.event.value} {paid.event.unit}
          </T>
          {!!paid.event.note && line('payNote', paid.event.note)}
          {line('payFrom', paid.from)}
          {line('payTo', paid.to)}
          {paid.event.unit === 'RLUSD' && line('payIssuer', rlusd.issuer)}
          <T color={c.accent} w={1}>
            {t('billValidated')} · #{paid.ledger}
          </T>
          <T>{date(paid.date)}</T>
          {line('txFee', xrp(BigInt(paid.fee)))}
          {line('billTx', paid.hash)}
        </Rise>
      ) : job ? (
        <View style={card}>
          <T>{t('payPending')}</T>
          {line('payTo', address)}
          {line('billTx', job.hash)}
          <Button alt disabled={busy} label={t('billRefresh')} onPress={refresh} icon="recover" />
        </View>
      ) : transfer && review ? (
        <View style={card}>
          <T w={1}>{t('directPay')}</T>
          <T size={28} w={2}>
            {transfer.value} {transfer.unit}
          </T>
          {!!transfer.note && line('payNote', transfer.note)}
          {line('payFrom', review.tx.Account)}
          {line('payTo', transfer.to)}
          {transfer.unit === 'RLUSD' && line('payIssuer', rlusd.issuer)}
          {line('txFee', xrp(BigInt(review.tx.Fee)))}
          {line('available', review.available)}
          <T size={14} color={toneColor(c, 'warning')}>
            {t('directPublic')}
          </T>
          <Authorization
            t={t}
            label={t('paySign')}
            busy={busy}
            bio={bio}
            disabled={blocked || !!p.paymentJob}
            run={(code) =>
              perform(async (active, save, current) => {
                const next = await submitPayment(
                  current,
                  transfer,
                  review,
                  active,
                  () => verify(code),
                  save,
                  entropy
                )
                if (active()) {
                  track(next.hash)
                  setReview(undefined)
                  edit('')
                  write('')
                  tick(0)
                }
              })
            }
          />
          <Button alt label={t('cancel')} disabled={busy} onPress={() => setReview(undefined)} />
        </View>
      ) : !x ? (
        <>
          <View style={card}>
            <View style={{ ...row, gap: 6, flexWrap: 'wrap' }}>
              {choice(t('billNew'), !direct, () => changeMode(false))}
              {choice(t('directPay'), direct, () => changeMode(true))}
            </View>
            {line(direct ? 'payTo' : 'billFor', address)}
            <View style={row}>
              {(['XRP', 'RLUSD'] as const).map((u) => choice(u, unit === u, () => pick(u)))}
            </View>
            <View style={{ gap: 6 }}>
              <T w={1}>
                {t('payValue')} · {unit}
              </T>
              <Input
                outlined
                editable={!busy}
                keyboardType="decimal-pad"
                accessibilityLabel={t('payValue') + ' · ' + unit}
                value={value}
                onChangeText={edit}
                placeholder={t('billAmountHint')}
                maxLength={19}
              />
            </View>
            <View style={{ gap: 6 }}>
              <T w={1}>{t('billNote')}</T>
              <Input
                outlined
                editable={!busy}
                accessibilityLabel={t('billNote')}
                value={note}
                onChangeText={write}
                placeholder={t('billNoteHint')}
                maxLength={80}
              />
            </View>
            {!direct && (
              <>
                <T w={1}>{t('billDuration')}</T>
                <View style={{ ...row, flexWrap: 'wrap', gap: 6 }}>
                  {periods.map((v, i) => choice(t(durations[i]), ttl === v, () => expire(v)))}
                </View>
              </>
            )}
          </View>
          {issued && (
            <View style={card}>
              {line('payIssuer', rlusd.issuer)}
              <T size={14}>{t('billTrust')}</T>
            </View>
          )}
          <T color={c.muted} size={14}>
            {direct ? t('directPublic') : price}
          </T>
          <Button
            disabled={busy || blocked || !!p.pending || !!p.paymentJob || !value}
            icon={direct ? 'shield' : 'lock'}
            label={t(direct ? 'billReview' : 'billSend')}
            onPress={create}
          />
          {(p.paymentJob || p.pending) && <T>{t('movePending')}</T>}
        </>
      ) : (
        <>
          <Rise style={card}>
            <View style={row}>
              <Icon name={proof ? 'doubleCheck' : 'time'} color={proof ? c.accent : c.text} />
              <T
                w={2}
                color={
                  proof
                    ? c.accent
                    : state === 'billExpired' || state === 'billFailed'
                      ? toneColor(c, 'warning')
                      : c.text
                }
              >
                {t(state!)}
              </T>
            </View>
            <T size={28} w={2}>
              {x.event.value} {x.event.unit}
            </T>
            {!!x.event.note && <T>{x.event.note}</T>}
            {!proof && line('billExpires', date(x.date + x.event.ttl))}
            {line('payFrom', x.to)}
            {line('payTo', x.from)}
            {issued && line('payIssuer', rlusd.issuer)}
            {proof && (
              <>
                <T color={c.accent} w={1}>
                  {t('billValidated')} · #{proof.ledger}
                </T>
                <T>{date(proof.date)}</T>
                {line('txFee', xrp(BigInt(proof.fee)))}
                {line('billTx', proof.hash)}
              </>
            )}
            {waiting && !proof && line('billTx', p.paymentJob!.hash)}
            {line('billRef', x.hash)}
          </Rise>
          {payable && review ? (
            <View style={card}>
              {line('txFee', xrp(BigInt(review.tx.Fee)))}
              {line('available', review.available)}
              <T size={14} color={toneColor(c, 'warning')}>
                {t('billPublic')}
              </T>
              <Authorization
                t={t}
                label={t('paySign')}
                busy={busy}
                bio={bio}
                run={(code) =>
                  perform(async (active, save, current) => {
                    await submitPayment(
                      current,
                      { kind: 'invoice', ref: x.hash },
                      review,
                      active,
                      () => verify(code),
                      save
                    )
                    if (active()) {
                      setReview(undefined)
                      tick(0)
                    }
                  })
                }
              />
            </View>
          ) : payable ? (
            <>
              <Button
                icon="shield"
                disabled={busy || !!p.paymentJob}
                label={t('billReview')}
                onPress={() =>
                  perform(async (active, _, current) => {
                    const q = await reviewPayment(current, { kind: 'invoice', ref: x.hash }, active)
                    if (active()) setReview(q)
                  })
                }
              />
              {p.paymentJob && <T>{t('movePending')}</T>}
              {issued && (
                <T size={14} color={c.muted}>
                  {t('billTrust')}
                </T>
              )}
            </>
          ) : null}
          {(!proof || waiting) && (!review || !payable) && (
            <Button alt disabled={busy} label={t('billRefresh')} onPress={refresh} icon="recover" />
          )}
        </>
      )}
      {busy ? (
        <T color={c.muted}>{t('checking')}</T>
      ) : error ? (
        <T color={toneColor(c, 'danger')}>{t(error)}</T>
      ) : info ? (
        <T color={c.accent}>{t(info)}</T>
      ) : null}
    </ScrollView>
  )
}
