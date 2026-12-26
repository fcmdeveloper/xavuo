import { Avatar } from './avatar'
import { DialogContext, toneColor } from './dialog'
import { ActivityInput } from './ui'
import React, { useContext, useEffect, useRef, useState } from 'react'
import { View, ScrollView, Keyboard, Switch } from 'react-native'
import { Colors, Touch, Rise, Icon, font, type Glyph } from './motion'
import { Button, T, Input, row, spread } from './ui'
import { entropy } from './device'
import { draftWriter } from './draft'
import {
  append,
  backed,
  noteStatus,
  blankNote,
  putVault,
  folders,
  ref,
  memoLimit,
  packedSize,
  filterNotes,
  type Notebook,
  type Content,
  type Vault,
  type Version,
} from './vault'
import type { Profile } from './core'
import type { Tr } from './workspace'
import type { Key } from './i18n'
import type { Save } from './transport'

export type Flush = React.MutableRefObject<(() => Promise<void>) | undefined>
export type Opened = { p: Profile; v: Vault; secret: Uint8Array; t: Tr; save: Save }
const panel = { padding: 16, borderRadius: 18, gap: 10 }
const filters = ['all', 'star', 'archived', 'deleted'] as const
const icons: Glyph[] = ['notes', 'star', 'archive', 'trash']
function when(time: number) {
  const d = new Date(time)
  const f = (n: number) => String(n).padStart(2, '0')
  return (
    [f(d.getDate()), f(d.getMonth() + 1), d.getFullYear()].join('/') +
    ' · ' +
    f(d.getHours()) +
    ':' +
    f(d.getMinutes())
  )
}
export function BookList({
  job,
  t,
  v,
  books,
  open,
  create,
  versions,
  backup,
  exportVault,
  customize,
  busy,
}: {
  t: Tr
  v: Vault
  job?: Profile['vaultJob']
  books: Notebook[]
  open: (book: Notebook) => void
  create: () => void
  versions: (book: Notebook) => void
  backup?: () => void
  exportVault: () => void
  customize: () => void
  busy: boolean
}) {
  const c = useContext(Colors)
  const [query, search] = useState(''),
    [mode, filter] = useState<(typeof filters)[number]>('all')
  const [folder, pick] = useState(''),
    [expanded, toggle] = useState(false)
  const show = useContext(DialogContext)
  const paths = folders(books)
  const rows = filterNotes(books, query, mode, folder)
  return (
    <>
      <View style={spread}>
        {v.icon !== undefined && (
          <Touch label={t('vaultStyle')} onPress={customize} disabled={busy}>
            <Avatar index={v.icon} size={44} />
          </Touch>
        )}
        <View style={{ flex: 1, gap: 5 }}>
          <T w={2} size={28}>
            {v.name}
          </T>
          <View style={{ ...row, gap: 6 }}>
            <Icon name="lock" size={14} color={c.accent} />
            <T size={13} color={c.muted}>
              {t('notes')} · {books.length}
            </T>
          </View>
        </View>
        <Touch
          disabled={busy}
          label={t('vaultTools')}
          onPress={() =>
            show(
              t('vaultTools'),
              undefined,
              [
                { text: t('vaultStyle'), icon: 'star', onPress: customize },
                { text: t('vaultExport'), icon: 'lock', onPress: exportVault },
                ...(backup ? [{ text: t('vaultRecover'), icon: 'recover' as const, onPress: backup }] : []),
                { text: t('cancel'), style: 'cancel' },
              ],
              'info'
            )
          }
        >
          <Icon name="menu" />
        </Touch>
        <Touch
          label={t('notesNew')}
          disabled={busy}
          onPress={create}
          style={{ borderRadius: 26, backgroundColor: c.accent }}
        >
          <Icon name="plus" size={26} color={c.onAccent} />
        </Touch>
      </View>
      {!!books.length && (
        <>
          <View style={row}>
            <View style={{ flex: 1 }}>
              <Input
                placeholder={t('searchNotes')}
                accessibilityLabel={t('searchNotes')}
                value={query}
                onChangeText={search}
                maxLength={120}
              />
            </View>
            {!!paths.length && (
              <Touch
                label={t('folder')}
                selected={expanded}
                onPress={() => toggle(!expanded)}
                style={{ borderRadius: 16, backgroundColor: expanded ? c.accent : c.surface }}
              >
                <Icon name="folder" color={expanded ? c.onAccent : c.accent} />
              </Touch>
            )}
          </View>
          {!!folder && !expanded && (
            <Touch label={t('all')} onPress={() => pick('')} style={row}>
              <Icon name="folder" color={c.accent} size={18} />
              <T color={c.accent} style={{ flex: 1 }}>
                {folder}
              </T>
              <Icon name="close" color={c.accent} size={17} />
            </Touch>
          )}
          {expanded && (
            <View style={{ paddingHorizontal: 12, borderRadius: 16, backgroundColor: c.surface }}>
              {['', ...paths].map((path) => (
                <Touch
                  key={path}
                  selected={folder === path}
                  label={path || t('all')}
                  style={{ ...row, paddingLeft: Math.min(4, path.split(' / ').length - 1) * 12 }}
                  onPress={() => {
                    pick(path)
                    toggle(false)
                  }}
                >
                  <Icon name={folder === path ? 'check' : 'folder'} size={18} color={c.accent} />
                  <T style={{ flex: 1 }} color={folder === path ? c.accent : c.text}>
                    {path || t('all')}
                  </T>
                </Touch>
              ))}
            </View>
          )}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={{ flexGrow: 0 }}
            contentContainerStyle={{ gap: 8 }}
          >
            {filters.map((key, i) => (
              <Touch
                key={key}
                label={t(key)}
                selected={mode === key}
                onPress={() => filter(key)}
                style={{
                  ...row,
                  borderRadius: 24,
                  paddingHorizontal: 14,
                  gap: 6,
                  backgroundColor: mode === key ? c.accent : c.surface,
                }}
              >
                <Icon name={icons[i]} size={16} color={mode === key ? c.onAccent : c.muted} />
                <T size={14} w={1} color={mode === key ? c.onAccent : c.text}>
                  {t(key)}
                </T>
              </Touch>
            ))}
          </ScrollView>
        </>
      )}
      {!books.length ? (
        <Rise
          style={{ ...panel, backgroundColor: c.surface, alignItems: 'center', gap: 18, paddingVertical: 32 }}
        >
          <Icon name="notes" size={44} color={c.accent} />
          <T w={2} size={19}>
            {t('emptyVault')}
          </T>
        </Rise>
      ) : !rows.length ? (
        <T color={c.muted}>{t('noMatches')}</T>
      ) : null}
      {rows.map((book, i) => {
        const status = noteStatus(book, v.id, job)
        const color =
          status === 'noteOnChain' ? c.accent : status === 'noteLocal' ? c.muted : toneColor(c, 'warning')
        const x = book.heads[0],
          conflict = book.heads.length > 1
        return (
          <Rise
            key={book.note}
            delay={Math.min(i, 5) * 35}
            style={{ ...panel, backgroundColor: c.surface, gap: 2, paddingBottom: 6 }}
          >
            <Touch
              label={x.title || t('untitled')}
              disabled={busy}
              onPress={() => (conflict || x.deleted ? versions(book) : open(book))}
              style={{ alignItems: 'stretch', gap: 7 }}
            >
              <View style={row}>
                {x.star && <Icon name="star" color={c.accent} size={18} />}
                <T w={2} size={18} limit={2} style={{ flex: 1 }}>
                  {x.title || t('untitled')}
                </T>
              </View>
              {!!x.body && (
                <T color={c.muted} limit={2} size={15}>
                  {x.body}
                </T>
              )}
              {!!(x.folder || x.tags) && (
                <View style={{ ...row, gap: 6 }}>
                  <Icon name="folder" size={15} color={c.accent} />
                  <T size={13} color={c.accent} style={{ flex: 1 }} limit={1}>
                    {[x.folder, x.tags].filter(Boolean).join(' · ')}
                  </T>
                </View>
              )}
              <View style={{ ...row, gap: 5 }}>
                <Icon
                  name={status === 'noteOnChain' ? 'check' : status === 'noteLocal' ? 'lock' : 'time'}
                  size={15}
                  color={color}
                />
                <T color={color} size={13} w={1} style={{ flex: 1 }}>
                  {t(status)}
                </T>
              </View>
              {conflict && (
                <T w={2} color={c.accent}>
                  {t('conflict')}
                </T>
              )}
            </Touch>
            <Touch label={t('noteHistory')} disabled={busy} onPress={() => versions(book)} style={spread}>
              <T color={c.muted} size={12}>
                {when(x.time)}
              </T>
              <View style={{ ...row, gap: 5 }}>
                <Icon name="time" size={16} color={c.accent} />
                <T color={c.accent} size={13}>
                  {book.versions.length}
                </T>
              </View>
            </Touch>
          </Rise>
        )
      })}
    </>
  )
}

export function NoteEditor({
  p,
  v,
  secret,
  t,
  save,
  book,
  note,
  drain,
  history,
  done,
}: Opened & { book?: Notebook; note: string; drain: Flush; history: () => void; done: () => void }) {
  const showDialog = useContext(DialogContext)
  const c = useContext(Colors)
  const [content, set] = useState<Content>(book?.heads[0] ?? blankNote)
  const [state, report] = useState<Key>(book ? 'stored' : 'device')
  const [busy, working] = useState(false)
  const current = useRef(v),
    base = useRef(book?.heads.map((x) => x.id) ?? [])
  const [writer] = useState(() =>
    draftWriter<Content>(async (value) => {
      if (!base.current.length && !value.title.trim() && !value.body.trim() && !value.folder && !value.tags)
        return
      const next = await append(p, current.current, secret, note, value, base.current, entropy)
      if (next === current.current) return
      await save(putVault(p, next))
      current.current = next
      base.current = [ref(next.records[next.records.length - 1])]
    }, report)
  )
  useEffect(() => {
    drain.current = writer.flush
    return () => {
      drain.current = undefined
      writer.dispose()
    }
  }, [drain, writer])
  function edit(part: Partial<Content>) {
    if (busy) return
    const value = { ...content, ...part }
    set(value)
    writer.write(value)
  }
  async function finish(next: () => void, remove = false) {
    Keyboard.dismiss()
    working(true)
    try {
      if (remove) writer.write({ ...content, deleted: true })
      await writer.flush()
      if (!base.current.length) done()
      else next()
    } catch {
      working(false)
      report('writeError')
    }
  }
  return (
    <>
      <View style={spread}>
        <View style={{ ...row, flex: 1, gap: 6 }}>
          <Icon name={state === 'writing' ? 'time' : 'lock'} color={c.accent} size={16} />
          <T style={{ flex: 1 }} size={13} color={state === 'writeError' ? c.text : c.muted}>
            {t(state)}
          </T>
        </View>
        <Touch
          label={t('done')}
          disabled={busy}
          onPress={() => finish(done)}
          style={{ borderRadius: 24, backgroundColor: c.accent, paddingHorizontal: 16 }}
        >
          <T w={2} color={c.onAccent}>
            {t('done')}
          </T>
        </Touch>
      </View>
      {state === 'writeError' && (
        <Button
          alt
          label={t('discardDraft')}
          disabled={busy}
          onPress={() =>
            showDialog(t('discardDraft'), t('writeError'), [
              { text: t('cancel'), style: 'cancel' },
              {
                text: t('discardDraft'),
                style: 'destructive',
                onPress: () => {
                  writer.dispose()
                  done()
                },
              },
            ])
          }
        />
      )}
      <ActivityInput
        insetX={13}
        insetY={10}
        value={content.title}
        accessibilityLabel={t('title')}
        placeholder={t('title')}
        autoCorrect={false}
        spellCheck={false}
        autoComplete="off"
        importantForAutofill="noExcludeDescendants"
        editable={!busy}
        maxLength={80}
        onChangeText={(title) => edit({ title })}
        style={{ fontFamily: font[2], fontSize: 26, color: c.text, minHeight: 56 }}
      />
      <ActivityInput
        insetX={13}
        insetY={10}
        multiline
        value={content.body}
        accessibilityLabel={t('body')}
        placeholder={t('body')}
        autoCorrect={false}
        spellCheck={false}
        autoComplete="off"
        importantForAutofill="noExcludeDescendants"
        editable={!busy}
        maxLength={5000}
        onChangeText={(body) => edit({ body })}
        style={{
          fontFamily: font[0],
          fontSize: 17,
          lineHeight: 26,
          color: c.text,
          minHeight: 180,
          maxHeight: 320,
          textAlignVertical: 'top',
        }}
      />
      <View style={{ ...row, justifyContent: 'flex-end' }}>
        <T size={12} color={c.muted}>
          {content.body.length} / 5000
        </T>
      </View>
      <Input
        value={content.folder}
        placeholder={t('folder')}
        accessibilityLabel={t('folder')}
        maxLength={120}
        editable={!busy}
        onChangeText={(folder) => edit({ folder })}
      />
      <Input
        value={content.tags}
        placeholder={t('tags')}
        accessibilityLabel={t('tags')}
        maxLength={160}
        editable={!busy}
        onChangeText={(tags) => edit({ tags })}
      />
      {(['star', 'archived'] as const).map((k) => (
        <View key={k} style={spread}>
          <View style={row}>
            <Icon name={k === 'star' ? 'star' : 'archive'} color={c.accent} />
            <T>{t(k)}</T>
          </View>
          <Switch
            accessibilityLabel={t(k)}
            disabled={busy}
            value={content[k]}
            onValueChange={(value) => edit({ [k]: value })}
            trackColor={{ true: c.accent }}
          />
        </View>
      ))}
      <Button alt disabled={busy} label={t('noteHistory')} onPress={() => finish(history)} icon="time" />
      <Button
        alt
        disabled={busy}
        label={t('toTrash')}
        icon="trash"
        onPress={() =>
          showDialog(t('toTrash'), undefined, [
            { text: t('cancel'), style: 'cancel' },
            { text: t('toTrash'), style: 'destructive', onPress: () => finish(done, true) },
          ])
        }
      />
    </>
  )
}

export function VersionList({
  p,
  v,
  t,
  book,
  busy,
  restore,
  publish,
}: {
  p: Profile
  v: Vault
  t: Tr
  book: Notebook
  busy: boolean
  restore: (x: Version) => void
  publish: (x: Version) => void
}) {
  const c = useContext(Colors)
  const show = useContext(DialogContext)
  const conflict = book.heads.length > 1
  const versions = [...book.heads, ...book.versions.filter((x) => !book.heads.includes(x))]
  return (
    <>
      <T w={2} size={26}>
        {t('noteHistory')}
      </T>
      {conflict && <T color={c.accent}>{t('noteConflict')}</T>}
      {p.trustJob && <T>{t('linePending')}</T>}
      {p.pending && <T>{t('chatPending')}</T>}
      {p.vaultJob && <T>{t('vaultPending')}</T>}
      {versions.map((x, i) => {
        const head = book.heads.includes(x)
        const size = packedSize(v, [x.entry])
        return (
          <Rise key={x.id} delay={Math.min(i, 4) * 30} style={{ ...panel, backgroundColor: c.surface }}>
            <View style={spread}>
              <T size={13} color={c.accent}>
                {head ? t('currentNote') : '#' + (versions.length - i)}
              </T>
              <T size={12} color={c.muted}>
                {when(x.time)}
              </T>
            </View>
            <T w={2} size={18}>
              {x.title || t('untitled')}
            </T>
            {!!x.body && <T select>{x.body}</T>}
            <T size={13} color={c.muted}>
              {[
                x.folder,
                x.tags,
                x.star ? t('star') : '',
                x.archived ? t('archived') : '',
                x.deleted ? t('deleted') : '',
              ]
                .filter(Boolean)
                .join(' · ')}
            </T>
            {backed(x.entry) ? (
              <Touch
                label={t('noteOnChain')}
                onPress={() =>
                  show(
                    t('noteOnChain'),
                    <T select>{'#' + x.entry.ledger + '\n\n' + x.entry.hash}</T>,
                    [],
                    'info'
                  )
                }
                style={{ ...row, gap: 6 }}
              >
                <Icon name="check" size={15} color={c.accent} />
                <T size={14} color={c.accent} style={{ flex: 1 }}>
                  {t('noteOnChain')} · #{x.entry.ledger}
                </T>
                <Icon name="info" color={c.accent} size={17} />
              </Touch>
            ) : (
              <T size={13} color={c.muted}>
                {t(p.vaultJob?.vault === v.id && p.vaultJob.record === x.id ? 'pending' : 'noteLocal')}
              </T>
            )}
            {!p.mainnet &&
              head &&
              !conflict &&
              !x.entry.hash &&
              p.vaultJob?.record !== x.id &&
              (size > memoLimit ? (
                <T size={14}>{t('tooLarge')}</T>
              ) : (
                <Button
                  disabled={busy || !!p.trustJob || !!p.vaultJob || !!p.pending}
                  label={t('vaultPublish')}
                  icon="arrowUp"
                  onPress={() => publish(x)}
                />
              ))}
            {(!head || conflict || x.deleted) && (
              <Button
                disabled={busy}
                alt
                label={t(conflict ? 'newVersion' : 'noteRestore')}
                icon="recover"
                onPress={() => restore(x)}
              />
            )}
          </Rise>
        )
      })}
    </>
  )
}
