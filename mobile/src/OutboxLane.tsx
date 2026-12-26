import React, { useContext, useEffect, useRef, useState } from 'react'
import { AppState, View } from 'react-native'
import type { Profile } from './core'
import { head, maxQueued, type Outgoing, type Edit } from './outbox'
import type { Active, Save } from './transport'
import type { Key } from './i18n'
import type { Tr } from './workspace'
import { Colors, Touch } from './motion'
import { DialogContext, toneColor } from './dialog'
import { previewRows } from './sendPreview'
import { PreparingBubble } from './bubble'
import { T, row } from './ui'

type Store = { enabled: boolean; edit: (edit: Edit) => Promise<void> }
export const OutboxContext = React.createContext<Store>({
  enabled: false,
  edit: async () => {
    throw Error('Locked')
  },
})
type Task = (active: Active, save: Save, p: Profile) => Promise<void>
export type Runner = (fn: Task, error: Key) => Promise<void>
export function useOutbox(p: Profile) {
  const { edit } = useContext(OutboxContext)
  const [local, show] = useState<Outgoing[]>([])
  const saving = useRef(new Set<string>())
  const rows = previewRows(p.outbox, local)
  const available = rows.length < maxQueued
  function forget(id: string) {
    show((old) => old.filter((x) => x.id !== id))
  }
  function push(message: Outgoing) {
    if (saving.current.has(message.id)) return
    saving.current.add(message.id)
    show((old) => [...old.filter((x) => x.id !== message.id), message])
    void edit({ add: message })
      .then(
        () => forget(message.id),
        () => {
          show((old) => old.map((x) => (x.id === message.id ? { ...message, paused: true } : x)))
        }
      )
      .finally(() => saving.current.delete(message.id))
  }
  return { available, push, forget, rows }
}

type Props = {
  p: Profile
  scope: string
  t: Tr
  busy: boolean
  box: ReturnType<typeof useOutbox>
  run: Runner
  deliver: (item: Outgoing, active: Active, save: Save, p: Profile) => Promise<void>
  failure: Key
}
export function OutboxLane({ p, scope, t, busy, box, run, deliver, failure }: Props) {
  const { enabled, edit } = useContext(OutboxContext)
  const c = useContext(Colors),
    dialog = useContext(DialogContext)
  const [failed, stop] = useState('')
  const rows = box.rows.filter((x) => x.scope === scope)
  const first = head(p, scope)
  const ready = enabled && !busy && first && first.id !== failed ? first.id : undefined
  const inFlight = useRef(false)
  const attempt = useRef(() => {})
  attempt.current = () => {
    if (!ready || !first || inFlight.current || AppState.currentState !== 'active') return
    inFlight.current = true
    void run(async (active, save, current) => {
      if (head(current, scope)?.id !== ready) return
      let committed = false
      const live = () => active() && AppState.currentState === 'active'
      try {
        await deliver(
          first,
          live,
          async (next) => {
            const promote = !committed && !!next.pending
            await save(next, promote ? first.id : undefined)
            if (promote) committed = true
          },
          current
        )
      } finally {
        if (live() && !committed) {
          stop(first.id)
          await edit({ id: first.id, action: 'pause' })
        }
      }
    }, failure).finally(() => {
      inFlight.current = false
    })
  }
  useEffect(() => {
    if (!ready) return
    const timer = setTimeout(() => attempt.current(), 0)
    return () => clearTimeout(timer)
  }, [ready])
  function manage(item: Outgoing, action: 'resume' | 'drop') {
    if (busy) return
    if (!p.outbox?.some((x) => x.id === item.id)) {
      if (action === 'drop') box.forget(item.id)
      else box.push({ ...item, paused: undefined })
      return
    }
    void edit({ id: item.id, action }).then(
      () => {
        if (failed === item.id) stop('')
      },
      () => dialog(t('storage'))
    )
  }
  return (
    <View>
      {rows.map((item, i) => {
        const saved = p.outbox?.some((x) => x.id === item.id)
        const paused = item.paused || failed === item.id
        const label = paused
          ? saved
            ? 'queuePaused'
            : 'queueUnsaved'
          : !saved || (!i && first)
            ? 'encrypting'
            : 'inQueue'
        return (
          <View key={item.id}>
            <PreparingBubble text={item.text} t={t} group={item.kind === 'channel'} label={label} />
            {item.kind === 'direct' &&
            item.batch &&
            p.pending?.event?.kind === 'fragment' &&
            p.pending.event.batch === item.batch ? (
              <T size={13} color={c.muted} style={{ textAlign: 'right' }}>
                {t('partsProgress')} {p.pending.event.index + 1}/{p.pending.event.total} · {t('pending')}
              </T>
            ) : (
              (paused || i > 0 || !first) && (
                <View style={{ ...row, justifyContent: 'flex-end' }}>
                  {paused && (
                    <Touch disabled={busy} label={t('retry')} onPress={() => manage(item, 'resume')}>
                      <T size={14} w={2} color={c.accent}>
                        {t('retry')}
                      </T>
                    </Touch>
                  )}
                  {(saved || paused) && (
                    <Touch disabled={busy} label={t('cancel')} onPress={() => manage(item, 'drop')}>
                      <T size={14} color={toneColor(c, 'danger')}>
                        {t('cancel')}
                      </T>
                    </Touch>
                  )}
                </View>
              )
            )}
          </View>
        )
      })}
      {!box.available && (
        <T size={14} color={toneColor(c, 'warning')}>
          {t('queueFull')}
        </T>
      )}
    </View>
  )
}
