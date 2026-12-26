import { entropyToMnemonic, mnemonicToSeed, validateMnemonic } from '@scure/bip39'
import { wordlist } from '@scure/bip39/wordlists/english.js'
import { base64, base64urlnopad, hex, utf8 } from '@scure/base'
import { ed25519, x25519 } from '@noble/curves/ed25519.js'
import { sha256 } from '@noble/hashes/sha2.js'
import { hkdf } from '@noble/hashes/hkdf.js'
import { gcm } from '@noble/ciphers/aes.js'
import { generateSeed, deriveKeypair, deriveAddress } from 'ripple-keypairs'

export type Words = { mnemonic: string; passphrase: string }
export type Item = { title: string; body: string }
export type Card = { mainnet?: true; account: string; signing: string; encryption: string }
export type Peer = { card: Card; pin: string }
export type Persona = { nft?: string; name: string; bio: string; avatar: number }
export type SocialEvent =
  | import('./fragment.ts').Fragment
  | import('./invoices.ts').Invoice
  | import('./groups.ts').GroupEvent
  | { kind: 'request' }
  | { kind: 'read'; message: string }
  | { kind: 'profile'; value: Persona }
  | { kind: 'edit'; previous: string; text: string }
export type Invitation = Pick<Letter, 'from' | 'hash' | 'sequence' | 'ledger' | 'index' | 'date'> & {
  frame: string
}
export type Keys = { transport: string; sign: string; box: string }
export type Letter = {
  parts?: { batch: string; hashes: string[]; total: number }
  event?: SocialEvent | import('./invoices.ts').DirectPayment
  id: string
  from: string
  to: string
  text: string
  fee?: string
  hash: string
  ledger: number
  sequence: number
  index?: number
  date?: number
}
export type Pending = {
  event?: SocialEvent
  blob: string
  hash: string
  to: string
  sequence: number
  last: number
  id: string
  text?: string
}
export type Coverage = { low: number; high: number; origin: boolean; gap: boolean }
export type Trouble = {
  to: string
  id: string
  text?: string
  event?: SocialEvent
  hash: string
  state: 'failed' | 'expired'
}
export type RecoveryMode = 'legacy' | 'split' | 'funds'
export type Profile = import('./instant.ts').InstantSettings & {
  recovery?: 'split' | 'funds'
  fundsKey?: string
  mainnet?: true
  otherWallets?: Profile[]
  nftWatch?: import('./nftWatch.ts').WatchAddress[]
  walletColor?: number
  chatStyle?: { color?: number; pattern: number }
  idleMinutes?: import('./inactivity.ts').Delay
  rooms?: Record<string, import('./epochs.ts').Room>
  spaces?: import('./groups.ts').Space[]
  vaults?: import('./vault.ts').Vault[]
  settled?: Record<string, import('./invoices.ts').Proof>
  failedInvoice?: string
  paymentJob?: import('./payments.ts').PaymentJob
  publicJob?: { hash: string; last: number; sequence: number }
  trustJob?: import('./trust.ts').TrustJob
  vaultJob?: { blob: string; hash: string; last: number; sequence: number; record: string; vault: string }
  persona?: Persona
  listening?: boolean
  requests?: Invitation[]
  ignored?: Record<string, number>
  hiddenMessages?: string[]
  hiddenPeers?: string[]
  blocked?: string[]
  coverage?: Coverage
  trouble?: Trouble
  keys?: Keys
  peers?: Peer[]
  letters?: Letter[]
  unread?: string[]
  groupUnread?: string[]
  outbox?: import('./outbox.ts').Outgoing[]
  groupQueue?: (import('./groups.ts').Delivery & { hash?: string })[]
  alerts?: { tone?: number; sound?: boolean; badge?: boolean; background?: boolean }
  quickSend?: boolean
  autoReadAfter?: number
  realReadPermit?: { wallet: string; after: number; limit: 100 }
  realReadUsage?: { wallet: string; day: number; used: number }
  readCandidates?: string[]
  pending?: Pending
  account: string
  pin: string
  messages: Item[]
  groups: Item[]
  notes: Item[]
  contacts: Item[]
}
export function generate(entropy: Uint8Array): Words {
  if (entropy.length !== 48) throw Error()
  try {
    return {
      mnemonic: entropyToMnemonic(entropy.slice(0, 32), wordlist),
      passphrase: entropyToMnemonic(entropy.slice(32), wordlist),
    }
  } finally {
    entropy.fill(0)
  }
}

function clean(value: string, count: number) {
  const text = value.trim().toLowerCase().replace(/\s+/g, ' ')
  if (text.split(' ').length !== count || !validateMnemonic(text, wordlist)) throw Error('Invalid words')
  return text
}

// Version 2 is the legacy default for historical fixtures and untagged backups.
// App creation always selects split explicitly. Keep the contact wire format v2.
export function financialKey(p: Profile) {
  if (p.recovery === 'funds') return !p.keys && !p.pin ? p.fundsKey : undefined
  if (p.fundsKey || (p.recovery !== undefined && p.recovery !== 'split')) return
  return p.keys?.transport
}
export async function identify(
  words: Words,
  mainnet = false,
  mode: RecoveryMode = 'legacy'
): Promise<Profile> {
  if (!['funds', 'split', 'legacy'].includes(mode)) throw Error('Unsupported recovery mode')
  const domain = mainnet ? 'XAVUO/mainnet/v2' : 'XAVUO/testnet/v2'
  const mnemonic = clean(words.mnemonic, 24)
  if (mode === 'funds' && words.passphrase) throw Error('Unexpected chat phrase')
  const passphrase = mode === 'funds' ? '' : clean(words.passphrase, 12)
  if (passphrase && (' ' + mnemonic + ' ').includes(' ' + passphrase + ' '))
    throw Error('Independent secrets required')
  const root = mode === 'legacy' ? domain : mainnet ? 'XAVUO/mainnet/v3' : 'XAVUO/testnet/v3'
  const derive = (seed: Uint8Array, role: string, size = 32) =>
    hkdf(sha256, seed, undefined, utf8.decode(root + '/' + role), size)
  const funds = await mnemonicToSeed(mnemonic, mode === 'legacy' ? passphrase : '')
  let transport: Uint8Array | undefined,
    seed: Uint8Array | undefined,
    sign: Uint8Array | undefined,
    box: Uint8Array | undefined
  try {
    transport = derive(funds, 'transport', 16)
    const family = generateSeed({ entropy: transport, algorithm: 'ed25519' })
    const account = deriveAddress(deriveKeypair(family).publicKey)
    if (mode === 'funds')
      return {
        ...(mainnet ? { mainnet: true as const } : {}),
        account,
        pin: '',
        recovery: 'funds',
        fundsKey: base64.encode(transport),
        messages: [],
        groups: [],
        notes: [],
        contacts: [],
      }
    seed = mode === 'legacy' ? funds : await mnemonicToSeed(mnemonic, passphrase)
    sign = derive(seed, 'sign')
    box = derive(seed, 'box')
    const data = [
      domain,
      account,
      base64urlnopad.encode(ed25519.getPublicKey(sign)),
      base64urlnopad.encode(x25519.getPublicKey(box)),
    ]
    const pin = hex.encode(sha256(utf8.decode(JSON.stringify(data))))
    const keys = { transport: base64.encode(transport), sign: base64.encode(sign), box: base64.encode(box) }
    return {
      ...(mainnet ? { mainnet: true as const } : {}),
      account,
      pin,
      ...(mode === 'split' ? { recovery: 'split' as const } : {}),
      keys,
      messages: [],
      groups: [],
      notes: [],
      contacts: [],
    }
  } finally {
    for (const secret of [funds, seed, transport, sign, box]) secret?.fill(0)
  }
}

export type Session = { proof: string; key: Uint8Array }
export function encodeProfile(profile: Profile, session: Session, random: Uint8Array) {
  if (random.length !== 48) throw Error()
  const nonce = random.slice(0, 12)
  const clear = utf8.decode(JSON.stringify(profile))
  try {
    const encrypted = gcm(
      session.key,
      nonce,
      utf8.decode('XAVUO/testnet/mobile/v1/' + session.proof)
    ).encrypt(clear)
    return JSON.stringify([1, session.proof, base64.encode(nonce), base64.encode(encrypted)])
  } finally {
    clear.fill(0)
  }
}
export function decodeProfile(blob: string, session: Session): Profile {
  const [version, proof, nonce, ciphertext] = JSON.parse(blob)
  if (version !== 1 || proof !== session.proof) throw Error()
  const clear = gcm(
    session.key,
    base64.decode(nonce),
    utf8.decode('XAVUO/testnet/mobile/v1/' + proof)
  ).decrypt(base64.decode(ciphertext))
  try {
    return JSON.parse(utf8.encode(clear))
  } finally {
    clear.fill(0)
  }
}

export const nodes = ['wss://s.altnet.rippletest.net:51233', 'wss://testnet.xrpl-labs.com'] as const
export function ledger(raw: string): number {
  return checkedLedger(raw, false)
}
export function checkedLedger(raw: string, mainnet: boolean): number {
  if (raw.length > 65536) throw Error()
  const result = JSON.parse(raw)
  const info = result.result?.info
  const last = info?.validated_ledger
  if (
    result.id !== 1 ||
    result.status !== 'success' ||
    info?.network_id !== (mainnet ? 0 : 1) ||
    !Number.isSafeInteger(last?.seq) ||
    last.seq < 1 ||
    !Number.isFinite(last.age) ||
    last.age < 0 ||
    last.age > 45 ||
    typeof info.complete_ledgers !== 'string' ||
    !info.complete_ledgers.split(',').some((r: string) => {
      const [lo, hi = lo] = r.split('-').map(Number)
      return /^\d+(-\d+)?$/.test(r) && lo > 0 && lo <= last.seq && last.seq <= hi
    })
  )
    throw Error('Unverified XRPL network')
  return last.seq
}
