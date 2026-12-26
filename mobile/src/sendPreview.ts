// A temporary view of one outgoing text. It never belongs to Profile or the signed queue.
export type Preview = { scope: string; text: string }
export function previewSlot(change: (view?: Preview) => void) {
  let current: Preview | undefined
  return (scope: string, text: string) => {
    if (current || !scope || !text.trim()) return
    const view = { scope, text }
    current = view
    change(view)
    return () => {
      if (current === view) {
        current = undefined
        change()
      }
    }
  }
}
export function previewText(view: Preview | undefined, scope: string, persisted: boolean) {
  return view?.scope === scope && !persisted ? view.text : undefined
}
