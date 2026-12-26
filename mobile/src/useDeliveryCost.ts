import { useState, useEffect } from 'react'
import { cost, quoteFee, xrp } from './cost'
import { network } from './transport'
import type { Tr } from './workspace'

export function quickSendHint(t: Tr) {
  return t('quickHint') + '\n' + [t('settings'), t('chats'), t('quick')].join(' → ')
}

// The quote is informational. Recheck the current fee and funds before every signature.
export function useDeliveryCost(t: Tr) {
  const [quote, set] = useState<{ fee: string; until: number }>()
  useEffect(() => {
    let active = true
    let timer: ReturnType<typeof setTimeout>
    async function read() {
      try {
        const fee = await network(() => active, quoteFee, true)
        if (active) set({ fee, until: Date.now() + 60000 })
      } catch {
        if (active) set(undefined)
      }
      if (active) timer = setTimeout(read, 55000)
    }
    read()
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [])
  return (n: number) => {
    if (!n) return t('freeLocal')
    const fee = quote && Date.now() < quote.until ? quote.fee : undefined
    return [
      t('gCost') + ' · ' + n + ' × (1 + ' + (fee ?? '≤100') + ') drops',
      fee ? t('feeEstimate') + ' · ' + xrp(cost(n, fee)) : '',
      t('feeCap') + ' · ' + xrp(cost(n, '100')),
    ]
      .filter(Boolean)
      .join('\n')
  }
}
