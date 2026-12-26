import { hex, utf8 } from '@scure/base'
import { sha256 } from '@noble/hashes/sha2.js'

// The identifier groups frames. Authenticity comes from the signed enrollment code.
const chunk = 384
const maxFrames = 96
function id(code: string) {
  return hex.encode(sha256(utf8.decode(code))).slice(0, 24)
}
export function frames(code: string) {
  if (!code || code.length > chunk * maxFrames || !/^[a-zA-Z0-9+/]+={0,2}\.[a-zA-Z0-9+/]{86}==$/.test(code))
    throw Error('MLS code')
  const total = Math.ceil(code.length / chunk),
    prefix = 'XVM1:' + id(code) + ':' + total + ':'
  return Array.from({ length: total }, (_, i) => prefix + i + ':' + code.slice(i * chunk, (i + 1) * chunk))
}
export function joinFrames(raw: string) {
  if (raw.length > 430 * maxFrames) throw Error('QR size')
  const lines = raw.split('\n')
  if (lines.length > maxFrames) throw Error('QR count')
  const code = lines.map((x) => x.split(':')[4]).join('')
  const expected = frames(code)
  if (expected.length !== lines.length || lines.some((x, i) => x !== expected[i])) throw Error('QR mismatch')
  return code
}
