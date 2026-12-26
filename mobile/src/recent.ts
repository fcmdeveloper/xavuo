export const pageSize = 24
// A stable first hash keeps a new arrival from evicting the row being read.
export function recent<T extends { hash: string }>(items: T[], first?: string) {
  const index = first ? items.findIndex((x) => x.hash === first) : -1
  const start = index < 0 ? Math.max(0, items.length - pageSize) : index
  return {
    items: start ? items.slice(start) : items,
    older: start ? items[Math.max(0, start - pageSize)].hash : undefined,
  }
}
