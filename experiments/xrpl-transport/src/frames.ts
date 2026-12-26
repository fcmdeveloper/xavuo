import { createHash, randomBytes } from 'node:crypto'

// Experimental binary layout: version, id[16], index, count, SHA-256[32], bytes.
// The digest checks consistency only. It does not authenticate the sender.
export const header = 51
export const capacity = 1019 - header
const maxParts = 8
const digest = (data: Buffer) => createHash('sha256').update(data).digest()

export function split(data: Buffer) {
  const count = Math.ceil(data.length / capacity)
  if (!count || count > maxParts) throw new Error('Size outside experiment')
  const prefix = Buffer.concat([Buffer.of(1), randomBytes(16)])
  const sum = digest(data)
  return Array.from({ length: count }, (_, i) => Buffer.concat([
    prefix, Buffer.of(i, count), sum, data.subarray(i * capacity, (i + 1) * capacity),
  ]))
}

export function assemble(frames: Buffer[]) {
  if (!frames.length || frames.length > 2 * maxParts) throw new Error('Frame budget')
  const parts = new Map<number, Buffer>()
  const first = frames[0]
  const count = first[18]
  for (const frame of frames) {
    const i = frame[17]
    if (frame.length <= header || frame.length > 1019 || frame[0] !== 1 ||
        !frame.subarray(1, 17).equals(first.subarray(1, 17)) ||
        !frame.subarray(18, header).equals(first.subarray(18, header)) ||
        count > maxParts || i >= count || (i < count - 1 && frame.length !== 1019)) {
      throw new Error('Invalid fragment')
    }
    const part = frame.subarray(header)
    const previous = parts.get(i)
    if (previous && !previous.equals(part)) throw new Error('Conflicting fragment')
    parts.set(i, part)
  }
  if (parts.size !== count) throw new Error('Missing fragment')
  const data = Buffer.concat(Array.from({ length: count }, (_, i) => parts.get(i)!))
  if (!digest(data).equals(first.subarray(19, header))) throw new Error('Digest mismatch')
  return data
}
