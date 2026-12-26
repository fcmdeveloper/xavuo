import React, { useContext, useEffect, useRef, useState } from 'react'
import { Switch, View } from 'react-native'
import type { Tr } from './workspace'
import { Button, Input, T, spread } from './ui'
import { Colors } from './motion'
import type { Key } from './i18n'
import { Authorization, type Verify } from './Authorization'
import { migration as native, nativeStretch, entropy, scanCode } from './device'
import type { Profile } from './core'
import { realm, wallets } from './realms'
import { BackupFields, readyWords } from './backup'
import { QR } from './contactCode'
import {
  type Bundle,
  invite,
  snapshot,
  encryptFile,
  decryptFile,
  goodPassword,
  parseInvite,
  comparison,
  sealTransfer,
  receiveTransfer,
  additions,
  restoreEntry,
  combine,
  PendingTransfer,
  MissingIdentity,
  TransferSize,
  UnsupportedNetwork,
  WrongIdentity,
} from './transfer'

type Mode = 'menu' | 'file' | 'send' | 'receive' | 'open' | 'preview' | 'words' | 'sent'
type Props = {
  backupOnly?: boolean
  top: () => void
  t: Tr
  p?: Profile
  bio: boolean
  settings: string
  verify: Verify
  file: string
  pick: (value: string) => void
  save: (next: Profile, settings: string) => Promise<void>
  locked: boolean
  exit: () => void
}
const blank = { mnemonic: '', passphrase: '' }
export function TransferScreen({
  t,
  p,
  bio,
  settings,
  verify,
  file,
  pick,
  save,
  locked,
  exit,
  top,
  backupOnly = false,
}: Props) {
  const c = useContext(Colors)
  const [mode, go] = useState<Mode>(backupOnly ? 'file' : file ? 'open' : 'menu'),
    [busy, setBusy] = useState(false),
    [error, fail] = useState<Key>()
  const [withKeys, include] = useState(false),
    [password, enter] = useState(''),
    [repeat, again] = useState('')
  const [qr, show] = useState(''),
    [receipt, mark] = useState(''),
    [matched, match] = useState(false)
  const [bundle, read] = useState<Bundle>(),
    [words, change] = useState(blank),
    [items, add] = useState<Profile[]>([])
  const live = useRef(true),
    running = useRef(false),
    secret = useRef<Uint8Array | undefined>(undefined)
  useEffect(() => {
    live.current = true
    return () => {
      live.current = false
      native.stopMove()
      secret.current?.fill(0)
    }
  }, [])
  useEffect(() => {
    top()
  }, [mode, items, top])
  const fresh = bundle ? additions(bundle, p) : []
  const current = fresh[items.length]
  const confirm = async (code: string) => {
    if (!live.current) return false
    if (p && !(await verify(code))) {
      fail('authFail')
      return false
    }
    return live.current
  }
  async function run(task: () => Promise<void>) {
    if (running.current) return
    running.current = true
    setBusy(true)
    fail(undefined)
    try {
      await task()
    } catch (e) {
      if (!live.current) return
      fail(
        e instanceof PendingTransfer
          ? 'movePending'
          : e instanceof MissingIdentity
            ? 'moveMissing'
            : e instanceof TransferSize
              ? 'moveLarge'
              : e instanceof UnsupportedNetwork
                ? 'moveNetwork'
                : e instanceof WrongIdentity
                  ? 'moveWrong'
                  : 'moveError'
      )
      if (mode === 'menu' || mode === 'send') {
        native.stopMove()
        include(false)
        show('')
        go('menu')
      }
    } finally {
      running.current = false
      if (live.current) setBusy(false)
    }
  }
  async function receive() {
    go('receive')
    const [host, port] = (await native.listenMove()).split('|')
    if (!live.current) {
      native.stopMove()
      return
    }
    const session = await invite(host, Number(port), entropy)
    if (!live.current) {
      session.secret.fill(0)
      return
    }
    secret.current = session.secret
    show(session.code)
    try {
      const packet = await native.readMove()
      if (!live.current) return
      read(receiveTransfer(packet, session))
      mark(comparison(packet))
      go('preview')
    } finally {
      session.secret.fill(0)
    }
  }
  async function send(code: string) {
    if (!p || !(await confirm(code))) return
    const raw = await snapshot(p, settings, withKeys, entropy)
    if (!live.current) return
    if (mode === 'file') {
      const encrypted = await encryptFile(raw, password, entropy, nativeStretch)
      enter('')
      again('')
      if (!live.current) return
      const result = await native.backupDocument(encrypted)
      if (result === 'saved') {
        pick('saved')
        if (live.current) exit()
      }
    } else {
      const packet = await sealTransfer(raw, qr, entropy)
      const { host, port } = parseInvite(qr)
      if (!live.current) return
      await native.sendMove(host, port, packet)
      mark(comparison(packet))
      go('sent')
    }
  }
  async function restore(code: string) {
    if (!bundle || !fresh.length || (!locked && p && fresh.some((w) => w.mainnet))) return
    if (receipt && !matched) return
    if (!bundle.withKeys && mode !== 'words') {
      go('words')
      return
    }
    let list = items
    if (!bundle.withKeys) {
      list = [...items, await restoreEntry(current, words)]
      if (list.length < fresh.length) {
        change(blank)
        add(list)
        return
      }
    }
    if (!(await confirm(code))) return
    if (bundle.withKeys)
      for (const entry of fresh) {
        if (!live.current) return
        list = [...list, await restoreEntry(entry)]
      }
    if (live.current) await save(combine(p, list, bundle.watch), bundle.settings)
  }
  function toggle(label: Key, value: boolean, set: (b: boolean) => void) {
    return (
      <View style={spread}>
        <T w={2} style={{ flex: 1 }}>
          {t(label)}
        </T>
        <Switch accessibilityLabel={t(label)} value={value} disabled={busy} onValueChange={set} />
      </View>
    )
  }
  const compare = (value: string) => (
    <View style={{ backgroundColor: c.surface, padding: 16, gap: 8, borderRadius: 16 }}>
      <T color={c.accent} w={2} size={23}>
        {value}
      </T>
      <T>{t('moveCompare')}</T>
    </View>
  )
  const blocked = !!p && !locked && fresh.some((w) => w.mainnet)
  return (
    <View style={{ gap: 14 }}>
      <T w={2} size={24}>
        {t(backupOnly ? 'removeOneCopy' : 'moveTitle')}
      </T>
      {backupOnly && <T>{t('removeCopyHint')}</T>}
      {mode === 'menu' && (
        <>
          {p && wallets(p).length > 0 && (
            <>
              <T>{t('moveDetails')}</T>
              <Button disabled={busy} label={t('moveFile')} onPress={() => go('file')} />
              <Button alt disabled={busy} label={t('moveSend')} onPress={() => go('send')} />
            </>
          )}
          <T size={19} w={2}>
            {t('restore')}
          </T>
          <Button
            alt
            label={t('moveOpen')}
            disabled={busy}
            onPress={() =>
              run(async () => {
                const result = await native.backupDocument('')
                if (result) {
                  pick(result)
                  if (live.current) go('open')
                }
              })
            }
          />
          <Button alt label={t('moveGet')} disabled={busy} onPress={() => run(receive)} />
        </>
      )}
      {(mode === 'file' || mode === 'send') && (
        <>
          {p &&
            wallets(p).map((w) => (
              <T key={realm(w) + w.account} size={14}>
                {realm(w)} ·{' '}
                {t(
                  w.recovery === 'funds'
                    ? 'fundsOnly'
                    : w.recovery === 'split'
                      ? 'fullWallet'
                      : 'legacyWallet'
                )}{' '}
                · {w.account}
              </T>
            ))}
          {toggle('moveKeys', withKeys, include)}
          <T w={2} color={withKeys ? '#D34F40' : c.muted}>
            {t(withKeys ? 'moveRisk' : 'moveWords')}
          </T>
          {mode === 'file' ? (
            <>
              <T>{t('movePath')}</T>
              <Input
                secureTextEntry
                editable={!busy}
                maxLength={128}
                placeholder={t('movePassword')}
                value={password}
                onChangeText={enter}
              />
              <Input
                secureTextEntry
                editable={!busy}
                maxLength={128}
                placeholder={t('moveRepeat')}
                value={repeat}
                onChangeText={again}
              />
            </>
          ) : qr ? (
            compare(comparison(qr))
          ) : (
            <>
              <T>{t('movePair')}</T>
              <Button
                label={t('moveScan')}
                disabled={busy}
                onPress={() =>
                  run(async () => {
                    const code = await scanCode()
                    if (code) {
                      parseInvite(code)
                      show(code)
                    }
                  })
                }
              />
            </>
          )}
          {(mode === 'file' || !!qr) && (
            <Authorization
              bio={bio}
              t={t}
              label={t(mode === 'file' ? 'moveFile' : 'moveConfirm')}
              busy={busy}
              disabled={mode === 'file' && (!goodPassword(password) || password !== repeat)}
              run={(code) => run(() => send(code))}
            />
          )}
        </>
      )}
      {mode === 'receive' && (
        <>
          <T>{t('movePair')}</T>
          {!!qr && (
            <>
              <View style={{ alignSelf: 'center' }}>
                <QR code={qr} width={224} />
              </View>
              {compare(comparison(qr))}
            </>
          )}
        </>
      )}
      {mode === 'sent' && (
        <>
          <T>{t('moveSent')}</T>
          {compare(receipt)}
        </>
      )}
      {mode === 'open' && !file && <T>{t('moveError')}</T>}
      {mode === 'open' && !!file && (
        <>
          <Input
            secureTextEntry
            maxLength={128}
            placeholder={t('movePassword')}
            value={password}
            onChangeText={enter}
          />
          <Button
            label={t('moveUnlock')}
            disabled={busy || !goodPassword(password)}
            onPress={() =>
              run(async () => {
                read(await decryptFile(file, password, nativeStretch))
                enter('')
                pick('')
                go('preview')
              })
            }
          />
        </>
      )}
      {mode === 'preview' && bundle && (
        <>
          {!!receipt && (
            <>
              {compare(receipt)}
              {toggle('moveYes', matched, match)}
            </>
          )}
          <T w={2}>
            {t('movePreview')} · {fresh.length}
          </T>
          {fresh.map((w) => (
            <T key={realm(w) + w.account}>
              {realm(w)} · {w.account}
            </T>
          ))}
          <T>
            {t('moveExisting')} · {bundle.entries.length - fresh.length}
          </T>
          {!!fresh.length && (
            <>
              <T>{t(bundle.withKeys ? 'moveRisk' : 'moveWords')}</T>
              {blocked ? (
                <T>{t('mainLock')}</T>
              ) : (
                <Authorization
                  bio={bio}
                  t={t}
                  label={t(bundle.withKeys ? 'moveAdd' : 'moveNext')}
                  required={!!p && bundle.withKeys}
                  busy={busy}
                  disabled={!!receipt && !matched}
                  run={(code) => run(() => restore(code))}
                />
              )}
            </>
          )}
        </>
      )}
      {mode === 'words' && current && (
        <>
          <T w={2}>
            {items.length + 1} / {fresh.length} · {realm(current)}
          </T>
          <T>{current.account}</T>
          <T>
            {t(
              current.recovery === 'funds'
                ? 'fundsOnly'
                : current.recovery === 'split'
                  ? 'fullWallet'
                  : 'legacyWallet'
            )}
          </T>
          <BackupFields
            key={realm(current) + current.account}
            seedOnly={current.recovery === 'funds'}
            busy={busy}
            words={words}
            change={change}
            t={t}
          />
          {(current.recovery === 'funds' ? !!words.mnemonic && !words.passphrase : readyWords(words)) && (
            <Authorization
              bio={bio}
              t={t}
              required={!!p && items.length + 1 === fresh.length}
              label={t(items.length + 1 === fresh.length ? 'moveAdd' : 'moveNext')}
              busy={busy}
              run={(code) => run(() => restore(code))}
            />
          )}
        </>
      )}
      {error && (
        <T color="#D34F40" w={2}>
          {t(error)}
        </T>
      )}
      <Button
        alt
        label={t(mode === 'sent' ? 'back' : 'cancel')}
        onPress={() => {
          pick('')
          exit()
        }}
        disabled={busy && mode !== 'receive'}
      />
    </View>
  )
}
