import React, { useState, useContext, useMemo, useEffect } from 'react'
import { View, ScrollView, Keyboard, Share, useWindowDimensions } from 'react-native'
import { T, Button, Input, row } from './ui'
import { Colors, Touch, Icon, Reduced } from './motion'
import { QR } from './contactCode'
import { frames, joinFrames } from './mlsQR'
import { runMLS, entropy, scanMLS } from './device'
import { archive, enroll, propose, room, restoreHistory, receiveCode, enrollmentStatus } from './epochs'
import type { Tr } from './workspace'
import type { Space } from './groups'
import type { Profile } from './core'
import type { Key } from './i18n'
import type { Active, Save } from './transport'
import { short } from './social'
import { DialogContext } from './dialog'
type Job = (task: (active: Active, save: Save, p: Profile) => Promise<void>, err: Key) => void
function ExchangeQR({ code, t }: { code: string; t: Tr }) {
  const c = useContext(Colors),
    reduced = useContext(Reduced)
  const { width } = useWindowDimensions()
  const parts = useMemo(() => frames(code), [code])
  const [i, step] = useState(0),
    [paused, pause] = useState(false)
  useEffect(() => {
    if (paused || parts.length === 1) return
    const timer = setInterval(() => step((k) => (k + 1) % parts.length), reduced ? 1150 : 780)
    return () => clearInterval(timer)
  }, [paused, parts, reduced])
  return (
    <View style={{ gap: 6 }}>
      <QR code={parts[i]} width={Math.max(160, Math.min(312, Math.floor(width - 88)))} />
      {parts.length > 1 && (
        <>
          <View style={{ ...row, justifyContent: 'center' }}>
            <Touch
              label={t('back')}
              onPress={() => {
                pause(true)
                step((i + parts.length - 1) % parts.length)
              }}
            >
              <Icon name="back" color={c.accent} />
            </Touch>
            <Touch label={t(paused ? 'mlsPlay' : 'mlsPause')} onPress={() => pause(!paused)}>
              <T w={2} color={c.accent}>
                {i + 1} / {parts.length} · {t(paused ? 'mlsPlay' : 'mlsPause')}
              </T>
            </Touch>
            <Touch
              label={t('next')}
              onPress={() => {
                pause(true)
                step((i + 1) % parts.length)
              }}
            >
              <Icon name="go" color={c.accent} />
            </Touch>
          </View>
          <T size={13} color={c.muted}>
            {t('mlsKeep')}
          </T>
        </>
      )}
    </View>
  )
}
export function MLSPanel({ p, s, t, busy, run }: { p: Profile; s: Space; t: Tr; busy: boolean; run: Job }) {
  const r = room(p, s),
    owner = p.account === s.owner,
    c = useContext(Colors)
  const [expanded, toggle] = useState(false),
    [input, write] = useState(''),
    [backup, set] = useState(''),
    [read, view] = useState(false)
  const show = useContext(DialogContext)
  const [qr, display] = useState(false),
    [manual, paste] = useState(false),
    [files, tools] = useState(false)
  const status = useMemo(() => (expanded ? enrollmentStatus(p, s) : undefined), [expanded, p, s])
  const [incoming, enter] = useState('')
  function share(code: string) {
    show(t('mlsSend'), t('mlsPrivate'), [
      { text: t('cancel'), style: 'cancel' },
      {
        text: t('mlsSend'),
        onPress: () => {
          void Share.share({ message: code }).catch(() => show(t('shareError')))
        },
      },
    ])
  }
  function act(k: 'mlsOffer' | 'mlsEnable' | 'mlsUse' | 'mlsRotate' | 'mlsBackup' | 'mlsRestore') {
    Keyboard.dismiss()
    function perform() {
      run(async (active, save, current) => {
        if (k === 'mlsBackup') {
          const code = await archive(current, s, entropy)
          if (active()) set(code)
          return
        }
        let code = incoming
        if (k === 'mlsEnable') {
          let raw
          try {
            raw = await scanMLS()
          } catch {
            if (active()) show(t('mlsCamera'))
            return
          }
          if (!active() || !raw) return
          try {
            code = joinFrames(raw)
          } catch {
            show(t('mlsProblem'))
            return
          }
        }
        let next: Profile
        try {
          next =
            k === 'mlsRestore'
              ? restoreHistory(current, s, input.trim())
              : k === 'mlsOffer'
                ? await propose(current, s, runMLS)
                : k === 'mlsRotate'
                  ? await enroll(current, s, '', runMLS, entropy, true)
                  : await receiveCode(current, s, code, runMLS, entropy)
        } catch {
          if (active()) show(t('mlsKeys'), t('mlsProblem'))
          return
        }
        if (!active()) return
        await save(next)
        if (active()) {
          write('')
          set('')
          if (k === 'mlsRestore') view(true)
          else {
            enter('')
            paste(false)
            display(!!room(next, s).out && !room(next, s).offers)
            if (!owner && room(next, s).live && !room(next, s).pending)
              show(t('mlsReady'), s.name, [], 'info')
          }
        }
      }, 'mlsProblem')
    }
    if (
      (r.live && (k === 'mlsEnable' || k === 'mlsUse' || k === 'mlsRotate')) ||
      (k === 'mlsOffer' && r.pending)
    )
      show(t(k), k === 'mlsOffer' ? t('mlsReset') : t('mlsReplace'), [
        { text: t('cancel'), style: 'cancel' },
        { text: t(k), onPress: perform },
      ])
    else perform()
  }
  const button = (k: Parameters<typeof act>[0], needs = false) => (
    <Button alt label={t(k)} disabled={busy || (needs && !input.trim())} onPress={() => act(k)} />
  )
  return (
    <View style={{ gap: 10, backgroundColor: c.surface, padding: 12, borderRadius: 18 }}>
      <Touch
        label={t('mlsKeys')}
        style={row}
        onPress={() => {
          toggle(!expanded)
          enter('')
          display(false)
          paste(false)
          tools(false)
          set('')
          write('')
          view(false)
        }}
      >
        <Icon name="shield" color={c.accent} />
        <T w={2} style={{ flex: 1 }}>
          {t('mlsKeys')}
          {r.live ? ' · ' + t('mlsEpoch') + ' ' + r.live.epoch : ''}
        </T>
        <Icon name={expanded ? 'close' : 'go'} />
      </Touch>
      {expanded && (
        <>
          <View style={row}>
            <T size={14} style={{ flex: 1 }}>
              {t(
                !status
                  ? 'mlsWait'
                  : r.live && !r.pending && !r.offers
                    ? 'mlsReady'
                    : owner
                      ? 'mlsOwner'
                      : 'mlsMember'
              )}
            </T>
            <Touch label={t('mlsKeys')} onPress={() => show(t('mlsKeys'), t('mlsScope'), [], 'info')}>
              <Icon name="info" color={c.accent} />
            </Touch>
          </View>
          {status && (
            <>
              {owner && (!r.live || r.offers) && (
                <T w={2} color={c.accent}>
                  {t('mlsReceived')} · {status.received.length} / {status.total}
                </T>
              )}
              {!owner && !r.pending && !r.live && (
                <Button label={t('mlsOffer')} icon="qr" disabled={busy} onPress={() => act('mlsOffer')} />
              )}
              {owner && status.rotate && button('mlsRotate')}
              {r.out && status.shareable && !r.offers && (
                <>
                  <T w={2}>{t(owner ? 'mlsToGroup' : 'mlsToOwner')}</T>
                  <Button
                    alt
                    label={t(qr ? 'mlsHide' : 'mlsShow')}
                    icon="qr"
                    disabled={busy}
                    onPress={() => display(!qr)}
                  />
                  {qr && <ExchangeQR key={r.out.slice(-32)} code={r.out} t={t} />}
                  <Touch label={t('mlsSend')} disabled={busy} onPress={() => share(r.out!)} style={row}>
                    <Icon name="arrowUp" color={c.accent} />
                    <T color={c.accent} w={2}>
                      {t('mlsSend')}
                    </T>
                  </Touch>
                </>
              )}
              {(owner || r.pending || r.live) && (
                <>
                  <Button
                    label={t(owner ? 'mlsScan' : 'mlsReply')}
                    disabled={busy}
                    icon="qr"
                    onPress={() => act('mlsEnable')}
                  />
                  <Touch
                    disabled={busy}
                    label={t('mlsManual')}
                    onPress={() => {
                      paste(!manual)
                      enter('')
                    }}
                  >
                    <T color={c.accent}>{t('mlsManual')}</T>
                  </Touch>
                  {manual && (
                    <>
                      <Input
                        multiline
                        editable={!busy}
                        accessibilityLabel={t('mlsManual')}
                        placeholder={t('mlsManual')}
                        value={incoming}
                        onChangeText={enter}
                      />
                      <Button
                        alt
                        disabled={busy || !incoming.trim()}
                        label={t('mlsUse')}
                        onPress={() => act('mlsUse')}
                      />
                    </>
                  )}
                </>
              )}
              {!owner && (r.pending || r.live) && (
                <Touch disabled={busy} label={t('mlsRenew')} onPress={() => act('mlsOffer')}>
                  <T color={c.muted}>{t('mlsRenew')}</T>
                </Touch>
              )}
            </>
          )}
          <Touch
            label={t('mlsFiles')}
            style={row}
            onPress={() => {
              tools(!files)
              set('')
              write('')
              view(false)
            }}
          >
            <Icon name="time" color={c.accent} />
            <T w={2} style={{ flex: 1 }}>
              {t('mlsFiles')}
            </T>
            <Icon name={files ? 'close' : 'go'} />
          </Touch>
          {files && (
            <>
              <T size={14} color={c.muted}>
                {t('mlsLocal')}
              </T>
              {r.history && button('mlsBackup')}
              {backup && (
                <>
                  <T w={2}>{t('mlsBackup')}</T>
                  <ScrollView nestedScrollEnabled style={{ maxHeight: 115 }}>
                    <T select size={12}>
                      {backup}
                    </T>
                  </ScrollView>
                </>
              )}
              <Input
                multiline
                editable={!busy}
                accessibilityLabel={t('mlsPaste')}
                placeholder={t('mlsPaste')}
                value={input}
                onChangeText={write}
              />
              {button('mlsRestore', true)}
              {r.history && (
                <Touch label={t('mlsHistory')} onPress={() => view(!read)}>
                  <T color={c.accent}>{t('mlsHistory')}</T>
                </Touch>
              )}
              {read &&
                Object.entries(r.history ?? {}).map(([id, h]) => (
                  <View key={id} style={{ gap: 6 }}>
                    <T w={2}>
                      {t('mlsEpoch')} {id.split('.')[1]} · {id.slice(0, 6)} · {Object.keys(h.messages).length}
                    </T>
                    {Object.entries(h.messages).map(([key, m]) => (
                      <View key={key}>
                        <T size={12} color={c.muted}>
                          # {m.channel} · {short(m.from)}
                        </T>
                        <T>{m.text}</T>
                      </View>
                    ))}
                  </View>
                ))}
            </>
          )}
        </>
      )}
    </View>
  )
}
