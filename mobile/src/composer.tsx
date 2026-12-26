import { ActivityInput } from './ui'
import React, { useContext } from 'react'
import { View } from 'react-native'
import { Colors, Touch, Icon, font } from './motion'
import { row } from './ui'

export function Composer({
  text,
  compose,
  focus,
  limit,
  placeholder,
  label,
  busy,
  canSend,
  publish,
}: {
  text: string
  compose: (text: string) => void
  focus?: (typing: boolean) => void
  limit: number
  placeholder: string
  label: string
  busy: boolean
  canSend: boolean
  publish: () => void
}) {
  const c = useContext(Colors)
  return (
    <View style={{ ...row, alignItems: 'flex-end', gap: 10 }}>
      <ActivityInput
        multiline
        onFocus={() => focus?.(true)}
        onBlur={() => focus?.(false)}
        value={text}
        editable={!busy}
        placeholder={placeholder}
        accessibilityLabel={placeholder}
        onChangeText={compose}
        maxLength={limit}
        autoCapitalize="sentences"
        autoCorrect={false}
        spellCheck={false}
        autoComplete="off"
        importantForAutofill="noExcludeDescendants"
        placeholderTextColor={c.muted}
        selectionColor={c.accent}
        style={{
          flex: 1,
          fontSize: 16,
          fontFamily: font[0],
          color: c.text,
          backgroundColor: c.surface,
          borderRadius: 23,
          minHeight: 48,
          maxHeight: 112,
          paddingHorizontal: 16,
          paddingVertical: 13,
        }}
      />
      <Touch
        label={label}
        disabled={!canSend}
        onPress={publish}
        style={{ borderRadius: 24, backgroundColor: c.accent }}
      >
        <Icon name="arrowUp" color={c.onAccent} size={24} />
      </Touch>
    </View>
  )
}
