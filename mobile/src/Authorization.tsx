import React, { useState } from 'react'
import type { Tr } from './workspace'
import { Button, Input, T } from './ui'
export type Verify = (code: string) => Promise<boolean>
export function Authorization({
  t,
  label,
  bio,
  busy,
  disabled,
  run,
  required = true,
}: {
  t: Tr
  label: string
  bio: boolean
  busy: boolean
  disabled?: boolean
  run: (code: string) => void
  required?: boolean
}) {
  const [code, set] = useState('')
  const pin = required && !bio
  return (
    <>
      {pin && (
        <Input
          secureTextEntry
          keyboardType="number-pad"
          maxLength={6}
          editable={!busy}
          placeholder={t('authPin')}
          value={code}
          onChangeText={set}
        />
      )}
      {required && bio && <T size={14}>{t('biometry')}</T>}
      <Button
        icon="shield"
        label={busy ? t('moveBusy') : label}
        disabled={disabled || busy || (pin && !/^\d{6}$/.test(code))}
        onPress={() => {
          set('')
          run(code)
        }}
      />
    </>
  )
}
