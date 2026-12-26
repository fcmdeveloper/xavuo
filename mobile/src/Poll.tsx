import React, { useState, useContext } from 'react'
import { View, ScrollView } from 'react-native'
import { T, Button, Input, row } from './ui'
import { Colors, Touch, Rise, Icon } from './motion'
import type { Tr } from './workspace'
import type { Poll } from './polls'
import { publication, spacePayload, type Link, type Ballot } from './groups'

export function PollForm({
  t,
  channel,
  link,
  send,
  cancel,
  busy,
}: {
  t: Tr
  channel: string
  link: Link
  send: (question: string, ballot: Ballot) => void
  cancel: () => void
  busy: boolean
}) {
  const c = useContext(Colors)
  const [title, set] = useState(''),
    [options, change] = useState(['', ''])
  const ballot: Ballot = ['poll', ...options.map((x) => x.trim())]
  let fits = true
  try {
    spacePayload(publication(link, channel, title.trim(), '0'.repeat(32), ballot))
  } catch {
    fits = false
  }
  return (
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 18, gap: 12 }}>
      <View style={row}>
        <T w={2} size={20} style={{ flex: 1 }}>
          {t('pollNew')}
        </T>
        <Touch label={t('cancel')} onPress={cancel}>
          <Icon name="close" />
        </Touch>
      </View>
      <Input
        accessibilityLabel={t('pollQuestion')}
        placeholder={t('pollQuestion')}
        value={title}
        onChangeText={set}
        maxLength={120}
      />
      {options.map((v, i) => (
        <View key={i} style={row}>
          <View style={{ flex: 1 }}>
            <Input
              accessibilityLabel={t('pollOption') + ' ' + (i + 1)}
              placeholder={t('pollOption') + ' ' + (i + 1)}
              value={v}
              maxLength={48}
              onChangeText={(x) => change(options.map((y, j) => (j === i ? x : y)))}
            />
          </View>
          {options.length > 2 && (
            <Touch label={t('remove')} onPress={() => change(options.filter((_, j) => j !== i))}>
              <Icon name="close" color={c.muted} />
            </Touch>
          )}
        </View>
      ))}
      {options.length < 5 && (
        <Touch label={t('pollAdd')} style={row} onPress={() => change([...options, ''])}>
          <Icon name="plus" color={c.accent} />
          <T color={c.accent}>{t('pollAdd')}</T>
        </Touch>
      )}
      <T size={14} color={c.muted}>
        {t(!fits && title.trim() && options.every((o) => o.trim()) ? 'pollInvalid' : 'pollHelp')}
      </T>
      <Button label={t('pollReview')} disabled={!fits || busy} onPress={() => send(title.trim(), ballot)} />
    </ScrollView>
  )
}
export function PollCard({
  poll,
  t,
  account,
  vote,
}: {
  poll: Poll
  t: Tr
  account: string
  vote?: (i: number) => void
}) {
  const c = useContext(Colors)
  const total = poll.votes.size
  const choice = poll.votes.get(account)
  const [changing, change] = useState(false)
  const editable = choice === undefined || changing
  return (
    <Rise
      style={{
        width: '88%',
        alignSelf: 'center',
        marginVertical: 8,
        backgroundColor: c.surface,
        borderRadius: 20,
        padding: 16,
        gap: 8,
      }}
    >
      <T size={13} color={c.accent} w={2}>
        {t('pollLabel')} · {total} {t(total === 1 ? 'pollOneVote' : 'pollVotes')}
      </T>
      <T size={18} w={2}>
        {poll.question}
      </T>
      {poll.options.map((label, i) => {
        const count = [...poll.votes.values()].filter((x) => x === i).length,
          selected = choice === i
        const width = total ? Math.round((100 * count) / total) : 0
        const content = (
          <>
            <View
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                bottom: 0,
                width: (width + '%') as `${number}%`,
                backgroundColor: c.accent + '26',
              }}
            />
            {selected && <Icon name="check" size={18} color={c.accent} />}
            <T w={selected ? 2 : 1} style={{ flex: 1 }}>
              {label}
            </T>
            <T w={2} color={c.accent}>
              {count}
            </T>
          </>
        )
        const style = {
          ...row,
          gap: 8,
          minHeight: 48,
          backgroundColor: c.background,
          borderRadius: 12,
          overflow: 'hidden' as const,
          padding: 10,
        }
        return vote && editable && !selected ? (
          <Touch
            key={label}
            selected={selected}
            label={label + ' · ' + count}
            onPress={() => {
              change(false)
              vote(i)
            }}
            style={style}
          >
            {content}
          </Touch>
        ) : (
          <View
            key={label}
            accessible
            accessibilityState={{ selected }}
            accessibilityLabel={label + ' · ' + count}
            style={style}
          >
            {content}
          </View>
        )
      })}
      {vote && choice !== undefined && (
        <Touch
          label={t(changing ? 'cancel' : 'pollChange')}
          style={{ ...row, gap: 6 }}
          onPress={() => change(!changing)}
        >
          <Icon name={changing ? 'close' : 'poll'} color={c.accent} size={18} />
          <T w={2} size={15} color={c.accent}>
            {t(changing ? 'cancel' : 'pollChange')}
          </T>
        </Touch>
      )}
      <T size={12} color={c.muted}>
        {t('pollHelp')}
      </T>
    </Rise>
  )
}
