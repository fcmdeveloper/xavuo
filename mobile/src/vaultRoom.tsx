import { Avatar, IconChoice } from './avatar'
import { DialogContext } from './dialog'
import React, { useContext, useEffect, useMemo, useRef, useState } from 'react'
import { ActivityIndicator, RefreshControl, Keyboard, ScrollView, Switch, View } from 'react-native'
import type { Profile } from './core'
import { Colors, Touch, Icon, Rise } from './motion'
import { Button, Input, Mark, T, row, spread } from './ui'
import type { Tr } from './workspace'
import type { Key } from './i18n'
import { entropy, nativeStretch, VaultKeyError } from './device'
import { fund, funded, type Active, type Save } from './transport'
import {
  backed,
  append,
  createOpenVault,
  openVault,
  putVault,
  styleVault,
  readVersions,
  randomId,
  migrate,
  pack,
  importText,
  exportText,
  type Vault,
  type Version,
} from './vault'
import { publishNote, reconcileNote, recoverNotes } from './vaultLedger'
import { BookList, NoteEditor, VersionList, type Flush } from './notebook'

export type Room = { kind: 'new' | 'recover' | 'import' } | { kind: 'open'; id: string }
export function VaultShelf({ p, t, enter }: { p: Profile; t: Tr; enter: (room: Room) => void }) {
  const c = useContext(Colors)
  const show = useContext(DialogContext)
  const vaults = p.vaults ?? []
  return (
    <>
      <View style={spread}>
        <T size={30} style={{ flex: 1 }} w={2}>
          {t('notes')}
        </T>
        {p.keys && (
          <Touch
            label={t('vaultTools')}
            onPress={() =>
              show(
                t('vaultTools'),
                undefined,
                [
                  ...(p.mainnet
                    ? []
                    : [
                        {
                          text: t('vaultRecover'),
                          icon: 'recover' as const,
                          onPress: () => enter({ kind: 'recover' }),
                        },
                      ]),
                  { text: t('vaultImport'), icon: 'lock', onPress: () => enter({ kind: 'import' }) },
                  {
                    text: t('vaultAbout'),
                    icon: 'info',
                    onPress: () => show(t('vaults'), t('vaultIntro') + '\n\n' + t('vaultRead'), [], 'info'),
                  },
                  { text: t('cancel'), style: 'cancel' },
                ],
                'info'
              )
            }
          >
            <Icon name="menu" />
          </Touch>
        )}
        {p.keys && (
          <Touch
            label={t('vaultNew')}
            style={{ borderRadius: 25, backgroundColor: c.accent }}
            onPress={() => enter({ kind: 'new' })}
          >
            <Icon name="plus" color={c.onAccent} />
          </Touch>
        )}
      </View>
      {p.vaultJob && (
        <Button label={t('vaultPending')} onPress={() => enter({ kind: 'recover' })} icon="time" />
      )}
      {!vaults.length && (
        <Rise
          style={{ gap: 12, alignItems: 'center', padding: 24, backgroundColor: c.surface, borderRadius: 22 }}
        >
          <Icon name="vault" size={38} color={c.accent} />
          <T w={2}>{t('vaults')}</T>
          <T color={c.muted} size={14}>
            {t(p.keys ? 'vaultIntro' : 'vaultKeys')}
          </T>
        </Rise>
      )}
      {!!p.notes.length && (
        <T color={c.muted}>
          {t('device')} · {p.notes.length}
        </T>
      )}
      {p.mainnet && vaults.length > 0 && <T color={c.muted}>{t('mainLocal')}</T>}
      {vaults.map((v, i) => (
        <Rise key={v.id} delay={Math.min(i, 4) * 50}>
          <Touch
            label={v.name}
            style={{ ...row, backgroundColor: c.surface, borderRadius: 18, padding: 16 }}
            onPress={() => enter({ kind: 'open', id: v.id })}
          >
            {v.icon !== undefined ? (
              <Avatar index={v.icon} size={48} />
            ) : (
              <View style={{ padding: 12, borderRadius: 18, backgroundColor: c.background }}>
                <Icon name="folder" size={24} color={c.accent} />
              </View>
            )}
            <View style={{ flex: 1, gap: 4 }}>
              <T w={2} size={18} limit={1}>
                {v.name}
              </T>
              <T color={c.muted} size={13}>
                {t('noteHistory')} · {v.records.length} · {p.mainnet ? 'Mainnet' : 'Testnet'}{' '}
                {v.records.filter(backed).length}/{v.records.length}
              </T>
            </View>
            {v.protected && <Icon name="lock" size={18} color={c.muted} />}
            <Icon name="go" color={c.accent} />
          </Touch>
        </Rise>
      ))}
    </>
  )
}
type Screen = 'new' | 'open' | 'recover' | 'import' | 'list' | 'export' | 'edit' | 'versions' | 'style'
type Props = {
  p: Profile
  t: Tr
  initial: Room
  save: Save
  active: Active
  exit: () => void
  drain: Flush
  backRef: React.MutableRefObject<() => void>
}
export function VaultRoom({ p, t, initial, save, active, exit, drain, backRef }: Props) {
  const showDialog = useContext(DialogContext)
  const c = useContext(Colors)
  const [page, go] = useState<Screen>(initial.kind)
  const [id, select] = useState(initial.kind === 'open' ? initial.id : '')
  const [name, title] = useState(''),
    [password, pass] = useState(''),
    [repeat, confirm] = useState('')
  const [icon, setIcon] = useState(0)
  const [move, moving] = useState(false)
  const [busy, working] = useState(false),
    [notice, say] = useState<Key>()
  const [note, choose] = useState('')
  const [code, write] = useState('')
  const [report, result] = useState<string>()
  const secret = useRef<Uint8Array | undefined>(undefined)
  const running = useRef(false),
    mounted = useRef(true)
  const live = () => mounted.current && active()
  const v = p.vaults?.find((x) => x.id === id)
  const books = useMemo(() => {
    if (!v || !secret.current) return []
    try {
      return readVersions(p, v, secret.current)
    } catch {
      return undefined
    }
  }, [v, page, id])
  const book = books?.find((b) => b.note === note)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      backRef.current = () => {}
      secret.current?.fill(0)
      secret.current = undefined
    }
  }, [])
  async function run(task: () => Promise<void>, message: Key = 'writeError') {
    if (running.current || !live()) return
    running.current = true
    working(true)
    say(undefined)
    Keyboard.dismiss()
    try {
      await task()
    } catch (error) {
      if (live()) say(error instanceof VaultKeyError ? 'vaultKeyError' : message)
    } finally {
      running.current = false
      if (live()) working(false)
    }
  }
  const navigate = (next: Screen) => {
    Keyboard.dismiss()
    say(undefined)
    result(undefined)
    go(next)
  }
  function back() {
    if (busy || running.current) return
    if (page === 'edit') {
      void run(async () => {
        await drain.current?.()
        if (live()) navigate('list')
      })
      return
    }
    if (page === 'versions' || page === 'export' || page === 'style') {
      write('')
      navigate('list')
      return
    }
    if (page === 'recover' && secret.current) {
      navigate('list')
      return
    }
    exit()
  }
  backRef.current = back
  function opened(vault: Vault, key: Uint8Array) {
    if (!live()) {
      key.fill(0)
      return
    }
    secret.current = key
    pass('')
    confirm('')
    select(vault.id)
    navigate('list')
  }
  function unlock(vault: Vault) {
    void run(async () => {
      const key = await openVault(p, vault, password, nativeStretch)
      try {
        readVersions(p, vault, key)
        opened(vault, key)
      } catch (error) {
        key.fill(0)
        throw error
      }
    }, 'vaultError')
  }
  useEffect(() => {
    if (initial.kind === 'open' && v && !v.protected) unlock(v)
  }, [])
  function create() {
    void run(async () => {
      const { vault: created, key } = await createOpenVault(p, name, password, entropy, nativeStretch)
      try {
        const vault = styleVault(created, icon)
        if (!live()) {
          key.fill(0)
          return
        }
        const next = move ? await migrate(p, vault, key, entropy) : putVault(p, vault)
        if (!live()) {
          key.fill(0)
          return
        }
        await save(next)
        opened(vault, key)
      } catch (error) {
        key.fill(0)
        throw error
      }
    })
  }
  function ask(action: Key, detail: Key, task: () => Promise<void>, target = p.account) {
    Keyboard.dismiss()
    showDialog(t(action), t(detail) + '\n\n' + target, [
      { text: t('cancel'), style: 'cancel' },
      { text: t(action), onPress: () => run(task, 'netError') },
    ])
  }
  async function reconcile(current: Profile, retry = false) {
    const checked = await reconcileNote(current, live, retry)
    if (!live()) return
    if (checked.profile !== current) await save(checked.profile)
    if (live()) say(checked.status === 'expired' ? 'vaultExpired' : checked.status)
  }
  function publish(x: Version) {
    ask(
      'vaultPublish',
      'vaultWarn',
      async () => {
        const sent = await publishNote(p, id, x.id, entropy, live, save)
        if (!live()) return
        say('pending')
        await reconcile(sent)
      },
      v!.name + ' · ' + (x.title || t('untitled')) + '\n' + p.account
    )
  }
  function restore(x: Version) {
    if (!v || !secret.current || !book) return
    const vault = v,
      key = secret.current,
      parents = book.heads.map((h) => h.id)
    showDialog(t('noteRestore'), x.title || t('untitled'), [
      { text: t('cancel'), style: 'cancel' },
      {
        text: t('newVersion'),
        onPress: () =>
          run(async () => {
            const next = await append(p, vault, key, note, { ...x, deleted: false }, parents, entropy)
            if (!live()) return
            await save(putVault(p, next))
            if (live()) navigate('list')
          }),
      },
    ])
  }
  const hint = (k: Key) => (
    <T size={14} color={c.muted}>
      {t(k)}
    </T>
  )
  const heading = (k: Key) => (
    <T size={26} w={2}>
      {t(k)}
    </T>
  )
  const field = (k: Key, value: string, set: (s: string) => void) => (
    <Input
      secureTextEntry
      placeholder={t(k)}
      accessibilityLabel={t(k)}
      value={value}
      onChangeText={set}
      editable={!busy}
      maxLength={128}
    />
  )
  const [pulling, setPulling] = useState(false)
  function refresh() {
    if (running.current || busy || !live()) return
    setPulling(true)
    void run(async () => {
      const found = await recoverNotes(p, live)
      if (!live()) return
      if (found.profile !== p) await save(found.profile)
      if (live()) say(found.coverage.gap ? 'gap' : found.coverage.origin ? 'synced' : 'partial')
    }, 'readFailure').finally(() => {
      if (live()) setPulling(false)
    })
  }
  const checkPending = p.vaultJob && (
    <View style={{ gap: 12, padding: 16, backgroundColor: c.surface, borderRadius: 16 }}>
      {hint('pending')}
      <Button
        disabled={busy}
        label={t('vaultCheck')}
        icon="recover"
        onPress={() => run(() => reconcile(p), 'readFailure')}
      />
      <Button
        disabled={busy}
        alt
        label={t('retrySame')}
        onPress={() => ask('retrySame', 'vaultWarn', () => reconcile(p, true))}
      />
    </View>
  )
  function screen() {
    if (page === 'new')
      return (
        <>
          {heading('vaultNew')}
          <Input
            value={name}
            onChangeText={title}
            editable={!busy}
            placeholder={t('vaultName')}
            accessibilityLabel={t('vaultName')}
            maxLength={48}
          />
          <T w={2}>{t('vaultStyle')}</T>
          <IconChoice profile t={t} value={icon} pick={setIcon} busy={busy} />
          {field('vaultPassword', password, pass)}
          {!!password && field('vaultRepeat', repeat, confirm)}
          {hint('vaultHelp')}
          {!!p.notes.length && (
            <View style={spread}>
              <T style={{ flex: 1 }}>
                {t('vaultLegacy')} · {p.notes.length}
              </T>
              <Switch value={move} disabled={busy} onValueChange={moving} trackColor={{ true: c.accent }} />
            </View>
          )}
          <Button
            label={password ? t('vaultCreateProtected') : t('vaultCreateLocal')}
            icon="lock"
            disabled={
              busy || !name.trim() || (!!password && (password.trim().length < 12 || password !== repeat))
            }
            onPress={create}
          />
        </>
      )
    if (page === 'open' && v)
      return (
        <>
          <View style={{ alignItems: 'center', gap: 16, paddingVertical: 26 }}>
            {v.icon !== undefined ? (
              <Avatar index={v.icon} size={64} />
            ) : (
              <Icon name="vault" color={c.accent} size={64} />
            )}
            <T w={2} size={24}>
              {v.name}
            </T>
          </View>
          {v.protected && field('vaultProtected', password, pass)}
          <Button
            label={t('vaultUnlock')}
            disabled={busy || (v.protected && !password)}
            onPress={() => unlock(v!)}
          />
        </>
      )
    if (page === 'recover')
      return (
        <>
          {heading('vaultRecover')}
          {checkPending}
          {hint('vaultRead')}
          <T select size={14}>
            {p.account}
          </T>
          <Button
            disabled={busy}
            label={t('vaultRecover')}
            icon="recover"
            onPress={() =>
              run(async () => {
                result(undefined)
                const found = await recoverNotes(p, live, (count) => {
                  if (live()) result(t('noteHistory') + ' · ' + count)
                })
                if (!live()) return
                if (found.profile !== p) await save(found.profile)
                if (live())
                  result(
                    t('noteHistory') +
                      ' · ' +
                      found.count +
                      '\n' +
                      t('range') +
                      ' · ' +
                      found.coverage.low +
                      ' – ' +
                      found.coverage.high +
                      '\n' +
                      t(found.coverage.origin ? 'reached' : found.coverage.gap ? 'gap' : 'partial')
                  )
              }, 'readFailure')
            }
          />
          {report && (
            <T color={c.accent} size={14}>
              {report}
            </T>
          )}
          {!p.mainnet && (
            <Button
              disabled={busy}
              alt
              label={t('faucet')}
              onPress={() =>
                ask('faucet', 'fundHelp', async () => {
                  if (await funded(p.account, live)) {
                    say('funded')
                    return
                  }
                  await fund(p.account, live)
                  if (live()) say('sentRequest')
                })
              }
            />
          )}
        </>
      )
    if (page === 'import' || page === 'export')
      return (
        <>
          {heading(page === 'import' ? 'vaultImport' : 'vaultExport')}
          {hint('vaultCopy')}
          {page === 'export' ? (
            <T select size={13}>
              {code}
            </T>
          ) : (
            <>
              <Input
                multiline
                placeholder={t('vaultData')}
                accessibilityLabel={t('vaultData')}
                value={code}
                onChangeText={write}
                maxLength={1400000}
              />
              <Button
                label={t('vaultImport')}
                disabled={busy || !code.trim()}
                onPress={() =>
                  run(async () => {
                    const next = importText(p, code)
                    await save(next)
                    if (live()) exit()
                  }, 'vaultError')
                }
              />
            </>
          )}
        </>
      )
    if (!v || !secret.current || !books) return hint('vaultError')
    if (page === 'style')
      return (
        <>
          {heading('vaultStyle')}
          <View style={{ alignItems: 'center', gap: 10 }}>
            <Avatar index={icon} size={80} />
            <T w={2} size={20}>
              {v.name}
            </T>
          </View>
          <IconChoice profile t={t} value={icon} pick={setIcon} busy={busy} />
          <Button
            label={t('save')}
            icon="check"
            disabled={busy || v.icon === icon}
            onPress={() =>
              run(async () => {
                await save(putVault(p, styleVault(v, icon)))
                if (live()) navigate('list')
              })
            }
          />
        </>
      )
    const context = { p, v, secret: secret.current, t, save }
    if (page === 'edit')
      return (
        <NoteEditor
          {...context}
          book={book}
          note={note}
          drain={drain}
          history={() => navigate('versions')}
          done={() => navigate('list')}
        />
      )
    if (page === 'versions' && book)
      return (
        <>
          {checkPending}
          <VersionList p={p} v={v} t={t} busy={busy} book={book} restore={restore} publish={publish} />
        </>
      )
    return (
      <BookList
        job={p.vaultJob}
        t={t}
        v={v}
        books={books}
        busy={busy}
        open={(book) => {
          choose(book.note)
          navigate('edit')
        }}
        create={() =>
          run(async () => {
            const fresh = await randomId(entropy)
            if (live()) {
              choose(fresh)
              navigate('edit')
            }
          })
        }
        versions={(book) => {
          choose(book.note)
          navigate('versions')
        }}
        customize={() => {
          setIcon(v.icon ?? 0)
          navigate('style')
        }}
        exportVault={() =>
          run(async () => {
            const data = await pack(p, v, v.records, entropy, 'backup')
            if (live()) {
              write(exportText(data))
              navigate('export')
            }
          })
        }
        backup={p.mainnet ? undefined : () => navigate('recover')}
      />
    )
  }
  return (
    <View style={{ flex: 1 }}>
      <View style={{ ...spread, paddingHorizontal: 18, paddingVertical: 6 }}>
        <Touch disabled={busy} label={t('back')} onPress={back}>
          <Icon name="back" />
        </Touch>
        <View style={{ ...row, gap: 4 }}>
          <Mark width={36} />
          <T color={c.accent} size={20} w={2}>
            xavuo.
          </T>
        </View>
      </View>
      {!pulling && (busy || notice) && (
        <View style={{ ...row, paddingHorizontal: 22, paddingVertical: 6 }}>
          {busy && <ActivityIndicator color={c.accent} />}
          <T color={c.accent} size={14} style={{ flex: 1 }}>
            {t(busy ? ((page === 'open' || page === 'new') && password ? 'vaultDeriving' : 'wait') : notice!)}
          </T>
        </View>
      )}
      <ScrollView
        key={page}
        refreshControl={
          page === 'list' || page === 'versions' || page === 'recover' ? (
            <RefreshControl
              accessibilityLabel={t('vaultSync')}
              refreshing={pulling}
              tintColor={c.accent}
              colors={[c.accent]}
              onRefresh={refresh}
            />
          ) : undefined
        }
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: 22 }}
      >
        <Rise style={{ gap: 16 }}>{screen()}</Rise>
      </ScrollView>
    </View>
  )
}
