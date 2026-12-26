// One writer per open editor. Never acknowledge a newer edit with an older save.
export function draftWriter<T>(
  save: (value: T) => Promise<void>,
  status: (phase: 'writing' | 'stored' | 'writeError') => void,
  delay = 850
) {
  let pending: { value: T } | undefined, timer: ReturnType<typeof setTimeout> | undefined
  let running: Promise<void> | undefined
  let disposed = false
  async function drain() {
    while (pending && !disposed) {
      const current = pending
      pending = undefined
      try {
        await save(current.value)
      } catch (error) {
        if (!pending) pending = current
        if (!disposed) status('writeError')
        throw error
      }
    }
    if (!disposed) status('stored')
  }
  async function flush() {
    clearTimeout(timer)
    if (!running && pending)
      running = drain().finally(() => {
        running = undefined
      })
    if (running) await running
    if (!disposed && pending) await flush()
  }
  return {
    write(value: T) {
      if (disposed) return
      pending = { value }
      status('writing')
      clearTimeout(timer)
      timer = setTimeout(() => {
        void flush().catch(() => {})
      }, delay)
    },
    flush,
    dispose() {
      disposed = true
      clearTimeout(timer)
      pending = undefined
    },
  }
}
