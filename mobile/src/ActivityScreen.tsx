import { selected as currentNetwork } from './realms'
import React, { useContext, useState, useEffect, useRef } from 'react'
import { View, FlatList, ScrollView, ActivityIndicator } from 'react-native'
import { Colors, Touch, Icon, Rise } from './motion'
import { T, row, spread, Button, Input } from './ui'
import { toneColor } from './dialog'
import { activity, combineActivity, type Activity, type Cursor } from './activity'
import { short } from './social'
import type { Tr } from './workspace'

export function Detail({ item, t }: { item: Activity; t: Tr }) {
  const c = useContext(Colors)
  const [raw, show] = useState(false)
  function field(label: string, value?: string) {
    return value == null ? null : (
      <View style={{ gap: 4 }}>
        <T size={13} color={c.muted}>
          {label}
        </T>
        <T select size={15}>
          {value}
        </T>
      </View>
    )
  }
  return (
    <ScrollView contentContainerStyle={{ padding: 20, gap: 18 }}>
      <Rise style={{ gap: 12 }}>
        <T size={24} w={2}>
          {item.type}
        </T>
        <T color={item.result === 'tesSUCCESS' ? c.accent : toneColor(c, 'danger')} w={2}>
          {item.result} · XRPL {currentNetwork()}
        </T>
        {item.date !== undefined && field(t('txTime'), new Date(item.date).toLocaleString())}
        {field('Hash', item.hash)}
        {field('Ledger', '#' + item.ledger + ' · ' + item.index)}
        {field(t('txAccount'), item.from)}
        {field(t('txDestination'), item.to)}
        {field(t('txDelivered'), item.delivered)}
        {field(t('txFee'), item.fee + ' drops')}
      </Rise>
      {item.memos.map((memo, i) => (
        <View key={i} style={{ padding: 16, gap: 12, borderRadius: 18, backgroundColor: c.surface }}>
          <T w={2}>
            Memo {i + 1} · {(memo.MemoData?.length ?? 0) / 2} bytes
          </T>
          {field('MemoType · HEX', memo.MemoType)}
          {field('MemoFormat · HEX', memo.MemoFormat)}
          {field('MemoData · HEX', memo.MemoData)}
        </View>
      ))}
      <Touch style={spread} label={t('txJson')} selected={raw} onPress={() => show(!raw)}>
        <T color={c.accent} w={1}>
          {t('txJson')}
        </T>
        <Icon name={raw ? 'close' : 'go'} />
      </Touch>
      {raw && (
        <T select size={12}>
          {JSON.stringify(item.raw, null, 2)}
        </T>
      )}
    </ScrollView>
  )
}
export function ActivityScreen({
  account,
  t,
  backRef,
}: {
  account: string
  t: Tr
  backRef: React.RefObject<(() => boolean) | undefined>
}) {
  const c = useContext(Colors)
  const [rows, setRows] = useState<Activity[]>([])
  const [more, setMore] = useState<Cursor>()
  const [range, coverage] = useState('')
  const [selected, open] = useState<Activity>()
  const [query, search] = useState('')
  const filters = ['all', 'incomingTx', 'outgoingTx', 'memos'] as const
  const [filter, pick] = useState<(typeof filters)[number]>('all')
  const [busy, loading] = useState(false)
  const [failed, fail] = useState(false)
  const generation = useRef(0)
  const running = useRef(false)
  async function load(cursor?: Cursor) {
    if (running.current) return
    running.current = true
    const id = ++generation.current
    const active = () => generation.current === id
    loading(true)
    fail(false)
    try {
      const page = await activity(account, active, cursor)
      if (!active()) return
      setRows((prev) => combineActivity(cursor ? prev : [], page.rows))
      coverage('#' + page.range.low + ' – #' + page.range.high)
      setMore(page.cursor)
    } catch {
      if (active()) fail(true)
    } finally {
      if (active()) {
        running.current = false
        loading(false)
      }
    }
  }
  useEffect(() => {
    void load()
    return () => {
      generation.current++
      running.current = false
    }
  }, [account])
  useEffect(() => {
    backRef.current = () => {
      if (!selected) return false
      open(undefined)
      return true
    }
    return () => {
      backRef.current = undefined
    }
  }, [selected, backRef])
  const needle = query.trim().toLowerCase()
  const data = rows.filter(
    (r) =>
      (filter === 'all' || filter === r.direction || (filter === 'memos' && r.memos.length > 0)) &&
      [r.hash, r.type, r.from, r.to, r.ledger].join(' ').toLowerCase().includes(needle)
  )
  if (selected) return <Detail item={selected} t={t} />
  return (
    <View style={{ flex: 1, gap: 10 }}>
      <View style={{ paddingHorizontal: 18, gap: 10 }}>
        <T size={25} w={2}>
          {t('txActivity')}
        </T>
        <T size={13} color={c.muted}>
          XRPL {currentNetwork()} · {range || short(account)}
        </T>
        <Input
          value={query}
          onChangeText={search}
          placeholder={t('txSearch')}
          accessibilityLabel={t('txSearch')}
          autoCapitalize="none"
          autoCorrect={false}
          maxLength={128}
        />
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
          {filters.map((k) => (
            <Touch
              key={k}
              label={t(k)}
              selected={filter === k}
              onPress={() => pick(k)}
              style={{
                backgroundColor: filter === k ? c.accent : c.surface,
                paddingHorizontal: 14,
                borderRadius: 24,
              }}
            >
              <T w={1} size={14} color={filter === k ? c.onAccent : c.text}>
                {t(k)}
              </T>
            </Touch>
          ))}
        </ScrollView>
      </View>
      <FlatList
        data={data}
        keyExtractor={(r) => r.hash}
        keyboardShouldPersistTaps="handled"
        refreshing={busy}
        onRefresh={() => load()}
        contentContainerStyle={{ gap: 9, padding: 18, paddingTop: 4 }}
        renderItem={({ item: r }) => (
          <Touch
            label={r.type + ' · ' + r.hash}
            onPress={() => open(r)}
            style={{ ...row, backgroundColor: c.surface, borderRadius: 18, padding: 15 }}
          >
            <View style={{ flex: 1, gap: 6 }}>
              <View style={spread}>
                <T w={2} limit={1} style={{ flex: 1 }}>
                  {r.type}
                </T>
                {r.delivered && (
                  <T w={2} size={14} limit={1} style={{ maxWidth: '55%' }} color={c.accent}>
                    {r.delivered}
                  </T>
                )}
              </View>
              <T size={13} color={c.muted} limit={1}>
                {t(r.direction)} · {short(r.direction === 'outgoingTx' ? (r.to ?? r.from) : r.from)}
                {r.memos.length ? ' · ' + r.memos.length + ' Memo' : ''}
              </T>
              <T size={12} color={r.result === 'tesSUCCESS' ? c.muted : toneColor(c, 'danger')}>
                {r.result === 'tesSUCCESS' ? '#' + r.ledger : r.result}
                {r.date ? ' · ' + new Date(r.date).toLocaleString() : ''}
              </T>
            </View>
            <Icon name="go" size={17} color={c.muted} />
          </Touch>
        )}
        ListEmptyComponent={!busy && !failed ? <T color={c.muted}>{t('txEmpty')}</T> : undefined}
        ListFooterComponent={
          <View style={{ gap: 9, paddingVertical: 10 }}>
            {busy ? (
              <ActivityIndicator color={c.accent} />
            ) : failed ? (
              <>
                <T color={toneColor(c, 'warning')}>{t('txError')}</T>
                <Button alt label={t('retry')} onPress={() => load()} />
              </>
            ) : more ? (
              <Button alt label={t('txOlder')} onPress={() => load(more)} />
            ) : (
              <T size={13} color={c.muted}>
                {t('txEnd')}
              </T>
            )}
          </View>
        }
      />
    </View>
  )
}
