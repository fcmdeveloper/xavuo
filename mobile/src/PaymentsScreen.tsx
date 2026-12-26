import React, { useState, useEffect, useContext } from 'react'
import { Keyboard, View } from 'react-native'
import { isValidClassicAddress } from 'ripple-address-codec'
import { T, Button, Input, row } from './ui'
import { Colors, Touch, Icon } from './motion'
import { toneColor } from './dialog'
import { QR } from './contactCode'
import { Authorization, type Verify } from './Authorization'
import type { Tr } from './workspace'
import type { Key } from './i18n'
import { realm, wallets } from './realms'
import type { Profile } from './core'
import { copyAddress, scanCode } from './device'
import { network, reviewPayment, submitPayment, checkPayment, type Active, type Save } from './transport'
import { PaymentError, gifts, spendable, type Gift, type Intent, type Review } from './payments'
import { readLines, currencyName, type Line } from './trust'
import { readNFTs, type Token } from './nfts'
import { Artwork } from './NFTChoice'
import { InsufficientFunds, HighFee, xrp, drops, snapshot } from './cost'

type Page = 'menu' | 'receive' | 'pay' | 'gift' | 'accept' | 'cancel'
type Props = {
  top: () => void
  p: Profile
  t: Tr
  busy: boolean
  bio: boolean
  verify: Verify
  run: (action: (active: Active, save: Save) => Promise<void>) => void
}
const action = { pay: 'paySign', gift: 'payNFT', accept: 'payAccept', cancel: 'payCancel' } as const
export function PaymentsScreen({ p, t, busy, bio, verify, run, top }: Props) {
  const c = useContext(Colors),
    net = realm(p)
  const [page, go] = useState<Page>('menu'),
    [error, fail] = useState<Key>(),
    [notice, tell] = useState<Key>()
  const [address, enter] = useState(''),
    [tag, setTag] = useState(''),
    [value, setValue] = useState(''),
    [asset, pick] = useState<Line>()
  const [lines, list] = useState<Line[]>([]),
    [nfts, tokens] = useState<Token[]>([]),
    [offers, show] = useState<Gift[]>([]),
    [count, more] = useState(6)
  const [minimum, setMin] = useState(''),
    [available, setAvailable] = useState(''),
    [draft, review] = useState<{ input: Intent; q: Review }>()
  const [hash, track] = useState(''),
    [poll, tick] = useState(0)
  useEffect(() => {
    top()
  }, [top, page, draft, error, notice, p.paymentJob])
  const own = wallets(p).filter((w) => w.account !== p.account && realm(w) === net)
  const warn = toneColor(c, 'warning')
  const card = { backgroundColor: c.surface, padding: 16, gap: 10, borderRadius: 18 }
  function perform(task: (active: Active, save: Save) => Promise<void>) {
    Keyboard.dismiss()
    run(async (active, save) => {
      fail(undefined)
      tell(undefined)
      try {
        await task(active, save)
      } catch (e) {
        if (active())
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
    })
  }
  function reset() {
    go('menu')
    review(undefined)
    fail(undefined)
    tell(undefined)
    enter('')
    setTag('')
    setValue('')
    pick(undefined)
    show([])
    tokens([])
    list([])
    more(6)
    setAvailable('')
    setMin('')
    track('')
    tick(0)
  }
  function check() {
    perform(async (active, save) => {
      const result = await checkPayment(p, active, save)
      if (!active()) return
      if (result === 'pending') {
        tick((n) => n + 1)
        return
      }
      track(p.paymentJob!.hash)
      if (result === 'valid') tell('payValid')
      else fail(result === 'expired' ? 'payExpired' : 'payFail')
    })
  }
  useEffect(() => {
    if (!busy && !error && p.paymentJob && poll < 6) {
      const timer = setTimeout(check, 4000)
      return () => clearTimeout(timer)
    }
  }, [busy, p.paymentJob, poll, error])
  function open(next: Page) {
    reset()
    go(next)
    if (next === 'accept') return
    perform(async (active) => {
      await network(active, async (call, n) => {
        if (next === 'receive') {
          const state = (await call('server_state')).state?.validated_ledger
          if (!state || state.seq < n) throw Error()
          if (active()) setMin(xrp(drops(state.reserve_base)))
          return
        }
        const w = await snapshot(call, p.account, n)
        if (!w) throw new InsufficientFunds()
        if (active()) setAvailable(xrp(w.available))
        if (next === 'pay') list((await readLines(call, p.account, w.ledger)).filter(spendable))
        if (next === 'gift') tokens(await readNFTs(call, p.account, w.ledger))
        if (next === 'cancel') show(await gifts(call, p.account, w.ledger))
      })
    })
  }
  function inspect(input: Intent) {
    perform(async (active) => {
      const q = await reviewPayment(p, input, active)
      if (active()) review({ input, q })
    })
  }
  function sign(code: string) {
    if (!draft) return
    perform(async (active, save) => {
      try {
        await submitPayment(p, draft.input, draft.q, active, () => verify(code), save)
        if (active()) reset()
      } catch (e) {
        if (active() && !(e instanceof PaymentError && e.reason === 'authFail')) review(undefined)
        throw e
      }
    })
  }
  const change = (a: string) => {
    enter(a.trim())
    setTag('')
    show([])
    fail(undefined)
  }
  const recipient = (
    <>
      <T w={2}>{t(page === 'accept' ? 'payFrom' : 'payTo')}</T>
      <Input
        value={address}
        editable={!busy}
        accessibilityLabel={t('address')}
        placeholder={t('pasteWallet')}
        onChangeText={change}
      />
      <Button
        alt
        disabled={busy}
        label={t('payScan')}
        onPress={() =>
          perform(async (active) => {
            const result = await scanCode()
            if (result && active()) {
              if (!isValidClassicAddress(result)) throw new PaymentError('payInvalid')
              change(result)
            }
          })
        }
      />
      {!!own.length && (
        <>
          <T color={c.muted} size={14}>
            {t('payOwn')} · {net}
          </T>
          {own.map((w) => (
            <Touch
              key={w.account}
              disabled={busy}
              label={w.account}
              style={card}
              onPress={() => change(w.account)}
            >
              <T color={w.account === address ? c.accent : c.text} w={2}>
                {w.persona?.name || t('payOwnName')}
              </T>
              <T size={14}>{w.account}</T>
            </Touch>
          ))}
        </>
      )}
    </>
  )
  const giftList = (
    <>
      {offers.slice(0, count).map((o) => (
        <View key={o.id} style={card}>
          <T w={2}>{t(page === 'cancel' ? 'payTo' : 'payFrom')}</T>
          <T select size={14}>
            {page === 'cancel' ? o.to : o.owner}
          </T>
          <T size={14} select>
            NFT · {o.token}
          </T>
          <Button
            disabled={busy}
            alt
            label={t(page === 'cancel' ? 'payCancel' : 'payAccept')}
            onPress={() =>
              inspect({ kind: page === 'cancel' ? 'cancel' : 'accept', offer: o.id, owner: o.owner })
            }
          />
        </View>
      ))}
      {offers.length > count && (
        <Button alt disabled={busy} label={t('payMore')} onPress={() => more(count + 6)} />
      )}
    </>
  )
  const q = draft?.q
  return (
    <View style={{ gap: 14 }}>
      <T w={2} size={24}>
        {t('payTitle')}
      </T>
      <T w={2} color={p.mainnet ? warn : c.accent}>
        {p.mainnet ? t('payReal') : 'XRPL Testnet'}
      </T>
      {error && (
        <T color={toneColor(c, 'danger')} w={2}>
          {t(error)}
        </T>
      )}
      {notice && (
        <T color={c.accent} w={2}>
          {t(notice)}
        </T>
      )}
      {!!hash && (
        <T select size={14}>
          {hash}
        </T>
      )}
      {p.paymentJob ? (
        <View style={card}>
          <T w={2}>{p.paymentJob.type}</T>
          <T>{t('payPending')}</T>
          <T select size={14}>
            {p.paymentJob.hash}
          </T>
          <Button disabled={busy} label={t('payCheck')} onPress={check} />
        </View>
      ) : q ? (
        <View style={card}>
          <T size={23} w={2}>
            {q.label}
          </T>
          <T color={c.muted}>{t('payFrom')}</T>
          <T select>{q.kind === 'accept' ? q.peer : p.account}</T>
          <T color={c.muted}>{t('payTo')}</T>
          <T select>{q.kind === 'accept' ? p.account : q.peer}</T>
          {q.tx.DestinationTag !== undefined && (
            <T w={2}>
              {t('payTagLabel')} · {String(q.tx.DestinationTag)}
            </T>
          )}
          {q.activation && (
            <T color={warn}>
              {t('payMinimum')} · {q.minimum}
            </T>
          )}
          {!!q.issuer && (
            <T select size={14}>
              {t('payIssuer')} · {q.issuer}
            </T>
          )}
          {!!q.token && (
            <T select size={14}>
              NFT · {q.token}
            </T>
          )}
          {draft && 'offer' in draft.input && (
            <T select size={14}>
              {t('payOffer')} · {draft.input.offer}
            </T>
          )}
          <T>
            {t('available')} · {q.available}
          </T>
          <T w={2}>
            {t('txFee')} · {xrp(BigInt(q.tx.Fee))}
          </T>
          {q.extra !== '0 XRP' && (
            <T>
              {t('payExtra')} · {q.extra}
            </T>
          )}
          {q.kind === 'gift' && <T>{t('payGiftHelp')}</T>}
          <T size={14} color={warn}>
            {t('payWarn')} {t('payFeeHelp')}
          </T>
          <Authorization t={t} label={t(action[q.kind])} busy={busy} bio={bio} run={sign} />
        </View>
      ) : page === 'menu' ? (
        <>
          <T select>{p.account}</T>
          {(
            [
              ['receive', 'payIn'],
              ['pay', 'payOut'],
              ['gift', 'payNFT'],
              ['accept', 'payOther'],
              ['cancel', 'payMine'],
            ] as const
          ).map(([id, label]) => (
            <Touch
              style={{ ...card, ...row }}
              key={id}
              disabled={busy}
              label={t(label)}
              onPress={() => open(id)}
            >
              <Icon name={id === 'receive' ? 'plus' : id === 'pay' ? 'network' : 'star'} color={c.accent} />
              <T w={2} style={{ flex: 1 }}>
                {t(label)}
              </T>
              <Icon name="go" color={c.muted} />
            </Touch>
          ))}
        </>
      ) : page === 'receive' ? (
        <>
          <QR code={p.account} width={216} />
          <T select w={2}>
            {p.account}
          </T>
          <Button
            disabled={busy}
            label={t('payCopy')}
            onPress={() =>
              perform(async () => {
                await copyAddress(p.account)
                tell('payCopied')
              })
            }
          />
          {!!minimum && (
            <T w={2}>
              {t('payMinimum')} · {minimum}
            </T>
          )}
          <T>{t('payRecvHelp')}</T>
        </>
      ) : page === 'pay' ? (
        <>
          <T w={2}>{t('payAsset')}</T>
          <Button
            label={'XRP · ' + t('available') + ' ' + available}
            alt={!!asset}
            disabled={busy}
            onPress={() => {
              pick(undefined)
              setValue('')
            }}
          />
          {lines.map((l) => (
            <Touch
              key={l.account + l.currency}
              disabled={busy}
              label={l.currency}
              style={card}
              onPress={() => {
                pick(l)
                setValue('')
              }}
            >
              <T w={2} color={l === asset ? c.accent : c.text}>
                {currencyName(l.currency)} · {l.balance}
              </T>
              <T size={14}>
                {t('payIssuer')} · {l.account}
              </T>
            </Touch>
          ))}
          {recipient}
          <Input
            editable={!busy}
            value={tag}
            keyboardType="number-pad"
            placeholder={t('payTagHint')}
            onChangeText={setTag}
          />
          <Input
            editable={!busy}
            keyboardType="decimal-pad"
            value={value}
            placeholder={t('payValue') + ' · ' + (asset ? currencyName(asset.currency) : 'XRP')}
            onChangeText={setValue}
          />
          <Button
            label={t('payReview')}
            disabled={busy || !address || !value}
            onPress={() =>
              inspect({
                kind: 'pay',
                to: address,
                value: value.replace(',', '.'),
                tag,
                asset: asset ? { issuer: asset.account, currency: asset.currency } : undefined,
              })
            }
          />
        </>
      ) : page === 'gift' ? (
        <>
          {recipient}
          <T>{t('payGiftHelp')}</T>
          {!busy && !nfts.length && !error && <T>{t('payNone')}</T>}
          {nfts.slice(0, count).map((n) => (
            <View key={n.id} style={card}>
              <Artwork token={n} size={74} />
              <T size={14}>{n.id}</T>
              <T size={14}>
                {t('payIssuer')} · {n.issuer}
              </T>
              <Button
                alt
                label={t('payReview')}
                disabled={busy || !address}
                onPress={() => inspect({ kind: 'gift', to: address, token: n.id })}
              />
            </View>
          ))}
          {nfts.length > count && <Button alt label={t('payMore')} onPress={() => more(count + 6)} />}
        </>
      ) : page === 'accept' ? (
        <>
          {recipient}
          <Button
            disabled={busy || !address}
            label={t('payLookup')}
            onPress={() =>
              perform(async (active) => {
                const list = await network(active, (call, n) => gifts(call, address, n, p.account))
                show(list)
                if (!list.length) throw new PaymentError('payNoGift')
              })
            }
          />
          {giftList}
        </>
      ) : (
        <>
          {!busy && !offers.length && !error && <T>{t('payNoGift')}</T>}
          {giftList}
        </>
      )}
      {busy && <T>{t('moveBusy')}</T>}
      {page !== 'menu' && !p.paymentJob && <Button disabled={busy} alt label={t('cancel')} onPress={reset} />}
    </View>
  )
}
