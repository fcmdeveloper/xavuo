// The switch is a draft until the user confirms and XRPL validates it.
export function visibility(previous: string, draft: string, partial = false) {
  if (draft) return draft === previous ? 'fieldPublished' : 'fieldWillPublish'
  if (previous) return 'fieldWillRemove'
  return partial ? 'fieldUnverified' : 'fieldOffline'
}

export function toggleField(enabled: boolean, previous: string, local?: string) {
  // Re-enabling a public field must not silently substitute an unsent local edit.
  return enabled ? previous || local || '' : ''
}
