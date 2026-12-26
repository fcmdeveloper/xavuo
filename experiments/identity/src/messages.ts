import { createHash, randomBytes } from 'node:crypto'
import { GeneralEncrypt, generalDecrypt, type GeneralJWE } from 'jose'
import { assemble, split } from '../../xrpl-transport/src/frames.ts'
import { fingerprint, publicBytes, verifyCard, type Card, type Identity } from './identity.ts'

const legacy = Buffer.from('XV02')
const compact = Buffer.from('XV03')
const header = { alg: 'ECDH-ES+A256KW', enc: 'A256GCM' }
const protectedHeader = Buffer.from(JSON.stringify(header)).toString('base64url')
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
const idBytes = 16
const signatureBytes = 64
export const maxTextBytes = 5000
export type Peer = { card: Card, pin: string }

function context(from: Card, to: Card) {
  if (from.account === to.account || from.encryption === to.encryption) throw new Error('Invalid route')
  return createHash('sha256').update(JSON.stringify([
    'XAVUO/testnet/v2/direct', fingerprint(from), fingerprint(to),
  ])).digest()
}

async function encryptionKey(card: Card) {
  return crypto.subtle.importKey('raw', publicBytes(card.encryption), 'X25519', true, [])
}

// JWE General JSON, fresh CEK per message. Sender gets a second wrap for history.
export async function seal(sender: Identity, peer: Peer, text: string, format: 'XV02' | 'XV03' = 'XV03') {
  const to = verifyCard(peer.card, peer.pin)
  if (!text || Buffer.byteLength(text) > maxTextBytes || Buffer.from(text).toString() !== text) throw new Error('Invalid text')
  const clear = Buffer.concat([randomBytes(idBytes), Buffer.from(text)])
  try {
    const encrypt = new GeneralEncrypt(clear).setProtectedHeader(header)
      .setAdditionalAuthenticatedData(context(sender.card, to))
    encrypt.addRecipient(await encryptionKey(to))
    encrypt.addRecipient(await encryptionKey(sender.card))
    const jwe = await encrypt.encrypt()
    const version = format === 'XV03' ? compact : legacy
    const body = version === compact ? pack(jwe) : Buffer.from(JSON.stringify(jwe))
    const signed = Buffer.concat([version, body])
    const signature = await crypto.subtle.sign('Ed25519', sender.signer, signed)
    return split(Buffer.concat([signed, Buffer.from(signature)]))
  } finally {
    clear.fill(0)
  }
}

// XV03 is a lossless transport encoding for this exact JWE profile. No compression.
// Reconstruct the fixed protected header and derive the external AAD from pinned cards.
function pack(jwe: GeneralJWE) {
  const field = (value: unknown, size?: number) => {
    if (typeof value !== 'string') throw new Error('Missing JWE field')
    const bytes = Buffer.from(value, 'base64url')
    if ((size && bytes.length !== size) || bytes.toString('base64url') !== value) throw new Error('JWE field')
    return bytes
  }
  if (jwe.protected !== protectedHeader || jwe.recipients.length !== 2) throw new Error('JWE profile')
  const wraps = jwe.recipients.flatMap(recipient => {
    const epk = recipient.header?.epk as Record<string, unknown>
    if (epk.crv !== 'X25519' || epk.kty !== 'OKP') throw new Error('JWE curve')
    return [field(epk.x, 32), field(recipient.encrypted_key, 40)]
  })
  return Buffer.concat([field(jwe.iv, 12), field(jwe.tag, 16), ...wraps, field(jwe.ciphertext)])
}

function unpack(body: Buffer, aad: Buffer): GeneralJWE {
  const fixed = 12 + 16 + 2 * (32 + 40)
  if (body.length <= fixed + idBytes || body.length > fixed + idBytes + maxTextBytes) throw new Error()
  const read = (offset: number, size: number) => body.subarray(offset, offset + size).toString('base64url')
  return {
    protected: protectedHeader, aad: aad.toString('base64url'), iv: read(0, 12), tag: read(12, 16),
    recipients: [28, 100].map(offset => ({
      header: { epk: { kty: 'OKP', crv: 'X25519', x: read(offset, 32) } },
      encrypted_key: read(offset + 32, 40),
    })),
    ciphertext: body.subarray(fixed).toString('base64url'),
  }
}

function parse(body: Buffer, aad: Buffer): GeneralJWE {
  const jwe: GeneralJWE = JSON.parse(decoder.decode(body))
  if (jwe.protected !== protectedHeader || jwe.aad !== aad.toString('base64url') ||
      !Array.isArray(jwe.recipients) || jwe.recipients.length !== 2 ||
      !Buffer.from(JSON.stringify(jwe)).equals(body) ||
      Object.keys(jwe).sort().join() !== 'aad,ciphertext,iv,protected,recipients,tag') throw new Error()
  for (const recipient of jwe.recipients) {
    const epk = recipient.header?.epk as Record<string, unknown> | undefined
    if (Object.keys(recipient).sort().join() !== 'encrypted_key,header' ||
        Object.keys(recipient.header!).join() !== 'epk' || !epk ||
        Object.keys(epk).sort().join() !== 'crv,kty,x' || epk.kty !== 'OKP' || epk.crv !== 'X25519' ||
        typeof epk.x !== 'string') throw new Error()
    publicBytes(epk.x)
  }
  return jwe
}

// Only pass frames from the verified Testnet route. The frame digest alone is untrusted.
export async function openMessage(self: Identity, peer: Peer, route: { from: string, to: string }, frames: Buffer[]) {
  const contact = verifyCard(peer.card, peer.pin)
  const [from, to] = route.from === self.card.account ? [self.card, contact] : [contact, self.card]
  if (route.from !== from.account || route.to !== to.account) throw new Error('Invalid route')
  const data = assemble(frames)
  try {
    const signed = data.subarray(0, -signatureBytes)
    const key = await crypto.subtle.importKey('raw', publicBytes(from.signing), 'Ed25519', false, ['verify'])
    const version = signed.subarray(0, 4)
    if ((!version.equals(legacy) && !version.equals(compact)) ||
        !await crypto.subtle.verify('Ed25519', key, data.subarray(-signatureBytes), signed)) throw new Error()
    const jwe = (version.equals(compact) ? unpack : parse)(signed.subarray(version.length), context(from, to))
    const { plaintext } = await generalDecrypt(jwe, self.reader, {
      keyManagementAlgorithms: [header.alg], contentEncryptionAlgorithms: [header.enc],
    })
    try {
      if (plaintext.length <= idBytes || plaintext.length > idBytes + maxTextBytes) throw new Error()
      return {
        id: Buffer.from(plaintext.subarray(0, idBytes)).toString('hex'),
        text: decoder.decode(plaintext.subarray(idBytes)),
      }
    } finally {
      plaintext.fill(0)
    }
  } catch {
    throw new Error('Message authentication failed')
  }
}
