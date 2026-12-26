import { selected as currentNetwork } from './realms'
import React, { useContext, useEffect, useMemo, useState } from 'react'
import { View } from 'react-native'
import { DialogContext, type Action } from './dialog'
import { T } from './ui'
import { Detail } from './ActivityScreen'
import { loadMessageActivity, type Activity } from './activity'
import { send, type Save, type Active } from './transport'
import { copyMessage, entropy } from './device'
import { hideKey, hideMessage, canAcknowledge, readIndex, short, type ThreadEntry } from './social'
import type { Letter, Profile } from './core'
import type { Key } from './i18n'
import type { Tr } from './workspace'
import type { Entry } from './bubble'

function Transaction({ letter, account, t }: { letter: Letter; account: string; t: Tr }) {
  const [info, show] = useState<Activity>()
  const [failed, fail] = useState(false)
  useEffect(() => {
    let active = true
    loadMessageActivity(account, letter, () => active)
      .then((x) => {
        if (active) show(x)
      })
      .catch(() => {
        if (active) fail(true)
      })
    return () => {
      active = false
    }
  }, [account, letter])
  return info ? (
    <Detail item={info} t={t} />
  ) : (
    <View style={{ gap: 10 }}>
      <T>{t(failed ? 'readFailure' : 'wait')}</T>
      <T select size={14}>
        {letter.hash}
      </T>
    </View>
  )
}

type Job = (task: (active: Active, save: Save, current: Profile) => Promise<void>, error: Key) => void
export type MessageMenu = ReturnType<typeof useMessageMenu>
export function useMessageMenu(p: Profile, t: Tr, busy: boolean, run: Job) {
  const dialog = useContext(DialogContext)
  const receipts = useMemo(() => readIndex(p), [p.letters])
  const hidden = useMemo(() => new Set(p.hiddenMessages), [p.hiddenMessages])
  function open(item: ThreadEntry, inspect?: (x: ThreadEntry) => void) {
    if (busy) return
    const own = item.from === p.account
    const concealed = hidden.has(hideKey(item))
    const receipt = receipts.get(item.hash)
    const actions: Action[] = []
    const tx = (letter: Letter) =>
      dialog(
        'XRPL ' + currentNetwork(),
        <Transaction letter={letter} account={p.account} t={t} />,
        [],
        'info'
      )
    const e = item.event
    const body = e?.kind === 'space' && e.action === 'post' ? e.body : item.text
    if (!concealed && !own && canAcknowledge(p, item.hash, item.from)) {
      actions.push({
        text: t(
          p.pending?.event?.kind === 'read' && p.pending.event.message === item.hash
            ? 'readPending'
            : 'notifyRead'
        ),
        icon: 'doubleCheck',
        onPress: () => {
          if (p.pending || p.trustJob || p.paymentJob || p.publicJob || p.vaultJob || p.groupQueue?.length)
            return dialog(t('notifyRead'), t('readBusy'), [], 'info')
          dialog(t('notifyRead'), t('readHelp') + '\n\n' + item.from, [
            { text: t('cancel'), style: 'cancel' },
            {
              text: t('notifyRead'),
              onPress: () =>
                run(async (active, save, current) => {
                  const peer = current.peers?.find((x) => x.card.account === item.from)
                  if (!peer || !canAcknowledge(current, item.hash, item.from)) throw Error()
                  await send(current, peer, { kind: 'read', message: item.hash }, entropy, active, save)
                }, 'netError'),
            },
          ])
        },
      })
    }
    if (receipt)
      actions.push({
        text: t(own ? 'readByPeer' : 'readSent') + ' · XRPL',
        icon: 'check',
        onPress: () => tx(receipt),
      })
    if (!concealed && inspect && !item.event && !item.parts && (own || item.versions || item.conflicts))
      actions.push({
        text: t(own ? 'editMessage' : 'revisions'),
        icon: 'notes',
        onPress: () => inspect(item),
      })
    if (!concealed && body)
      actions.push({
        text: t('copyMessage'),
        icon: 'copy',
        onPress: () => void copyMessage(body).catch(() => dialog(t('copyError'))),
      })
    const deliveries =
      item.parts || (own && e?.kind === 'space' && e.action === 'post' && e.batch)
        ? (p.letters?.filter((x) => hideKey(x) === hideKey(item)) ?? [])
        : [item]
    actions.push({
      text: t('viewLedger'),
      icon: 'network',
      onPress: () => {
        if (deliveries.length < 2) return tx(item)
        dialog(
          t('viewLedger'),
          undefined,
          [
            ...deliveries.map((l) => ({
              text:
                (l.event?.kind === 'fragment'
                  ? t('partsProgress') + ' ' + (l.event.index + 1) + '/' + l.event.total
                  : short(l.to)) +
                ' · #' +
                l.ledger +
                (receipts.has(l.hash) ? ' · ' + t('readByPeer') : ''),
              icon: 'go' as const,
              onPress: () => tx(l),
            })),
            { text: t('cancel'), style: 'cancel' },
          ],
          'info'
        )
      },
    })
    actions.push({
      text: t(concealed ? 'revealHere' : 'hideHere'),
      icon: 'archive',
      onPress: () =>
        run(async (_, save, current) => {
          await save(hideMessage(current, item, !concealed))
        }, 'storage'),
    })
    dialog(t('messageActions'), undefined, [...actions, { text: t('cancel'), style: 'cancel' }], 'info')
  }
  return (item: Entry) => ({
    concealed: 'ledger' in item && hidden.has(hideKey(item)),
    read: receipts.has(item.hash),
    menu: 'ledger' in item ? (inspect?: (x: ThreadEntry) => void) => open(item, inspect) : undefined,
  })
}
