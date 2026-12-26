import { useEffect, useState } from 'react'
export function useDelayed(hash?: string) {
  const [delayed, set] = useState<string>()
  useEffect(() => {
    set(undefined)
    if (!hash) return
    const timer = setTimeout(() => set(hash), 30000)
    return () => clearTimeout(timer)
  }, [hash])
  return !!hash && hash === delayed
}
