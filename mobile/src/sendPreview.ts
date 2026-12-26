import type { Outgoing } from './outbox.ts'

// Keep the optimistic bubble only until that exact ID is stored. Identical
// messages are allowed. A later keystroke belongs solely to the composer.
export function previewRows(saved: Outgoing[] = [], local: Outgoing[]) {
  const stored = new Set(saved.map((m) => m.id))
  return [...saved, ...local.filter((m) => !stored.has(m.id))]
}
