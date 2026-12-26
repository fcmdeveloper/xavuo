import { base64, base64urlnopad as url, hex, utf8 } from '@scure/base'
import { ed25519, x25519 } from '@noble/curves/ed25519.js'
import { sha256 } from '@noble/hashes/sha2.js'
import { concatBytes as join } from '@noble/hashes/utils.js'
import { aeskw, gcm } from '@noble/ciphers/aes.js'
import { isValidClassicAddress } from 'ripple-address-codec'
import type { Card, Profile, Peer, Words } from './core.ts'
import { identify } from './core.ts'

export const maxBytes = 968 - 4 - 172 - 16 - 64
const bytes = utf8.decode
const digest = (data: string[]) => sha256(bytes(JSON.stringify(data)))
export function fingerprint({ account, signing, encryption, mainnet }: Card) {
  if (!isValidClassicAddress(account) || signing === encryption) throw Error()
  for (const field of [signing, encryption]) {
    if (typeof field !== 'string' || field.length !== 43 || url.encode(url.decode(field)) !== field)
      throw Error()
  }
  if (!ed25519.utils.isValidPublicKey(url.decode(signing), false)) throw Error()
  return hex.encode(digest([mainnet ? 'XAVUO/mainnet/v2' : 'XAVUO/testnet/v2', account, signing, encryption]))
}

export function mine(p: Profile): Card {
  if (!p.keys) throw Error()
  const sign = base64.decode(p.keys.sign),
    box = base64.decode(p.keys.box)
  try {
    const card = {
      ...(p.mainnet ? { mainnet: true as const } : {}),
      account: p.account,
      signing: url.encode(ed25519.getPublicKey(sign)),
      encryption: url.encode(x25519.getPublicKey(box)),
    }
    if (fingerprint(card) !== p.pin) throw Error()
    return card
  } finally {
    sign.fill(0)
    box.fill(0)
  }
}

export async function activate(p: Profile, words: Words) {
  const restored = await identify(words, !!p.mainnet, p.recovery ? 'split' : 'legacy')
  if (p.keys || p.account !== restored.account) throw Error()
  if (p.recovery === 'funds') {
    if (!p.fundsKey || p.fundsKey !== restored.keys?.transport || p.pin) throw Error('Wallet mismatch')
    return { ...p, pin: restored.pin, recovery: 'split' as const, keys: restored.keys, fundsKey: undefined }
  }
  if (p.pin !== restored.pin) throw Error()
  return { ...p, keys: restored.keys }
}

export function publicCode({ account, signing, encryption, mainnet }: Card) {
  return [mainnet ? 'xavuo-mn-v2' : 'xavuo-tn-v2', account, signing, encryption].join('.')
}
export function parseCode(input: string, mainnet = false): Peer {
  const [prefix, account, signing, encryption, ...rest] = input.trim().split('.')
  if (
    input.length > 150 ||
    prefix !== (mainnet ? 'xavuo-mn-v2' : 'xavuo-tn-v2') ||
    rest.length ||
    !account ||
    !signing ||
    !encryption
  )
    throw Error()
  const card = { ...(mainnet ? { mainnet: true as const } : {}), account, signing, encryption }
  return { card, pin: fingerprint(card) }
}
export function pair(p: Profile, peer: Peer) {
  route(p, peer)
  const peers = p.peers ?? []
  if (peers.some((x) => x.card.account === peer.card.account)) throw Error()
  // A previously unknown contact can have older messages hidden by the previous scan.
  return { ...p, coverage: undefined, peers: [peer, ...peers] }
}
function route(p: Profile, peer: Peer) {
  const self = mine(p)
  if (
    !!peer.card.mainnet !== !!p.mainnet ||
    peer.pin !== fingerprint(peer.card) ||
    self.account === peer.card.account ||
    self.encryption === peer.card.encryption
  )
    throw Error()
  return self
}

// XV03, identical to the lab's two-recipient JWE. RFC 7516 §5.1 and RFC 7518 §4.6.2.
// Concat KDF with SHA-256, exactly one block for A256KW, empty apu/apv.
const alg = 'ECDH-ES+A256KW'
const prot = url.encode(bytes(JSON.stringify({ alg, enc: 'A256GCM' })))
const aad = (sender: string, recipient: string, mainnet?: boolean) =>
  bytes(
    prot +
      '.' +
      url.encode(digest([mainnet ? 'XAVUO/mainnet/v2/direct' : 'XAVUO/testnet/v2/direct', sender, recipient]))
  )
export function wrapKey(secret: Uint8Array, pub: Uint8Array) {
  const z = x25519.getSharedSecret(secret, pub)
  try {
    return sha256
      .create()
      .update(Uint8Array.of(0, 0, 0, 1))
      .update(z)
      .update(Uint8Array.of(0, 0, 0, alg.length))
      .update(bytes(alg))
      .update(new Uint8Array(8))
      .update(Uint8Array.of(0, 0, 1, 0))
      .digest()
  } finally {
    z.fill(0)
  }
}
function wrap(key: Uint8Array, recipient: Card, eph: Uint8Array) {
  const kek = wrapKey(eph, url.decode(recipient.encryption))
  try {
    return join(x25519.getPublicKey(eph), aeskw(kek).encrypt(key))
  } finally {
    kek.fill(0)
  }
}
export type Entropy = () => Promise<Uint8Array>
export async function seal(
  p: Profile,
  peer: Peer,
  text: string,
  entropy: Entropy,
  version: 'XV03' | 'XV04' = 'XV03'
) {
  const self = route(p, peer)
  const data = bytes(text)
  if (!text.trim() || data.length > maxBytes || utf8.encode(data) !== text) throw Error()
  // Each native call returns 48 independent random bytes.
  const random = await Promise.all([entropy(), entropy(), entropy()])
  const [a, b, c] = random
  const sign = base64.decode(p.keys!.sign)
  try {
    if (random.some((x) => x.length !== 48)) throw Error()
    const key = a.subarray(0, 32),
      id = a.subarray(32),
      iv = b.subarray(32, 44)
    const clear = join(id, data)
    try {
      const encrypted = gcm(key, iv, aad(p.pin, peer.pin, p.mainnet)).encrypt(clear)
      const signed = join(
        bytes(version),
        iv,
        encrypted.subarray(-16),
        wrap(key, peer.card, b.subarray(0, 32)),
        wrap(key, self, c.subarray(0, 32)),
        encrypted.subarray(0, -16)
      )
      const body = join(signed, ed25519.sign(signed, sign))
      // Independent public frame id. Never expose the encrypted logical id.
      return {
        id: hex.encode(id),
        frame: join(Uint8Array.of(1), c.subarray(32), Uint8Array.of(0, 1), sha256(body), body),
      }
    } finally {
      clear.fill(0)
    }
  } finally {
    for (const buf of [...random, sign, data]) buf.fill(0)
  }
}

export function frameVersion(frame: Uint8Array) {
  if (
    frame.length <= 1019 - maxBytes ||
    frame.length > 1019 ||
    frame[0] !== 1 ||
    frame[17] !== 0 ||
    frame[18] !== 1
  )
    throw Error()
  const body = frame.subarray(51)
  const version = utf8.encode(body.subarray(0, 4))
  if (
    (version !== 'XV03' && version !== 'XV04') ||
    hex.encode(sha256(body)) !== hex.encode(frame.subarray(19, 51))
  )
    throw Error()
  return version
}
export function open(p: Profile, peer: Peer, from: string, to: string, frame: Uint8Array) {
  const self = route(p, peer)
  const outgoing = from === self.account
  const sender = outgoing ? self : peer.card
  if (from !== sender.account || to !== (outgoing ? peer.card : self).account) throw Error()
  const version = frameVersion(frame)
  const body = frame.subarray(51),
    signed = body.subarray(0, -64)
  if (!ed25519.verify(body.subarray(-64), signed, url.decode(sender.signing), { zip215: false }))
    throw Error()
  const jwe = signed.subarray(4),
    offset = outgoing ? 100 : 28
  const box = base64.decode(p.keys!.box)
  try {
    const kek = wrapKey(box, jwe.subarray(offset, offset + 32))
    try {
      const key = aeskw(kek).decrypt(jwe.subarray(offset + 32, offset + 72))
      try {
        const auth = outgoing ? aad(p.pin, peer.pin, p.mainnet) : aad(peer.pin, p.pin, p.mainnet)
        const clear = gcm(key, jwe.subarray(0, 12), auth).decrypt(
          join(jwe.subarray(172), jwe.subarray(12, 28))
        )
        try {
          const payload = clear.subarray(16),
            text = utf8.encode(payload)
          if (hex.encode(bytes(text)) !== hex.encode(payload)) throw Error()
          return {
            id: hex.encode(clear.subarray(0, 16)),
            text,
            ...(version === 'XV04' ? { structured: true } : {}),
          }
        } finally {
          clear.fill(0)
        }
      } finally {
        key.fill(0)
      }
    } finally {
      kek.fill(0)
    }
  } finally {
    box.fill(0)
  }
}
