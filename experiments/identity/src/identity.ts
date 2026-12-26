import { createHash, hkdfSync } from 'node:crypto'
import { ed25519, x25519 } from '@noble/curves/ed25519.js'
import { generateMnemonic, mnemonicToSeedWebcrypto, validateMnemonic } from '@scure/bip39'
import { wordlist } from '@scure/bip39/wordlists/english.js'
import xrpl, { isValidClassicAddress, Wallet } from 'xrpl'

export type Backup = Readonly<{ mnemonic: string, passphrase: string }>
export type Card = Readonly<{ account: string, signing: string, encryption: string }>

export function createBackup(): Backup {
  return Object.freeze({
    mnemonic: generateMnemonic(wordlist, 256),
    passphrase: generateMnemonic(wordlist, 128),
  })
}

function phrase(value: string, count: number) {
  if (typeof value !== 'string' || value.length > 512) throw new Error('Invalid backup')
  const text = value.normalize('NFKD').trim().replace(/\s+/gu, ' ')
  if (text.split(' ').length !== count || !validateMnemonic(text, wordlist)) throw new Error('Invalid backup')
  return text
}

async function derive(backup: Backup, role: 'financial' | 'transport' | 'sign' | 'box' | 'cache' | 'recovery') {
  const words = phrase(backup.mnemonic, 24)
  const pass = phrase(backup.passphrase, 12)
  if ((' ' + words + ' ').includes(' ' + pass + ' ')) throw new Error('Independent backup required')
  const seed = await mnemonicToSeedWebcrypto(words, pass)
  try {
    return new Uint8Array(hkdfSync('sha256', seed, '', 'XAVUO/testnet/v2/' + role,
      role === 'financial' || role === 'transport' ? 16 : 32))
  } finally {
    seed.fill(0)
  }
}

async function wallet(backup: Backup, role: 'transport' | 'financial') {
  const entropy = await derive(backup, role)
  try {
    return Wallet.fromEntropy(entropy, { algorithm: xrpl.ECDSA.ed25519 })
  } finally {
    entropy.fill(0)
  }
}

// No financial signer is returned or held by a messaging session.
export async function financialAddress(backup: Backup) {
  return (await wallet(backup, 'financial')).classicAddress
}

export function transportWallet(backup: Backup) {
  return wallet(backup, 'transport')
}

export function cacheMaterial(backup: Backup) {
  return derive(backup, 'cache')
}

export function recoveryMaterial(backup: Backup) {
  return derive(backup, 'recovery')
}

async function pair(bytes: Uint8Array, role: 'box' | 'sign') {
  try {
    const name = role === 'box' ? 'X25519' : 'Ed25519'
    const pub = (role === 'box' ? x25519 : ed25519).getPublicKey(bytes)
    const x = Buffer.from(pub).toString('base64url')
    const key = await crypto.subtle.importKey('jwk', {
      kty: 'OKP', crv: name, x, d: Buffer.from(bytes).toString('base64url'),
    }, name, false, [role === 'box' ? 'deriveBits' : 'sign'])
    return { x, key }
  } finally {
    bytes.fill(0)
  }
}

export function publicBytes(value: string) {
  if (typeof value !== 'string' || value.length !== 43) throw new Error('Invalid public key')
  const bytes = Buffer.from(value, 'base64url')
  if (bytes.length !== 32 || bytes.toString('base64url') !== value) throw new Error('Invalid public key')
  return bytes
}

export function fingerprint(card: Card) {
  if (!isValidClassicAddress(card.account) || card.signing === card.encryption) throw new Error('Invalid card')
  publicBytes(card.signing)
  publicBytes(card.encryption)
  return createHash('sha256').update(JSON.stringify([
    'XAVUO/testnet/v2', card.account, card.signing, card.encryption,
  ])).digest('hex')
}

// The expected fingerprint must come from an independent trusted channel.
export function verifyCard(input: Card, expected: string): Card {
  const card = Object.freeze({ account: input.account, signing: input.signing, encryption: input.encryption })
  if (fingerprint(card) !== expected) throw new Error('Contact key changed')
  return card
}

export async function restoreIdentity(backup: Backup, expected?: string) {
  const account = (await transportWallet(backup)).classicAddress
  const signing = await pair(await derive(backup, 'sign'), 'sign')
  const box = await pair(await derive(backup, 'box'), 'box')
  const card = Object.freeze({ account, signing: signing.x, encryption: box.x })
  if (expected !== undefined) verifyCard(card, expected)
  return Object.freeze({ card, signer: signing.key, reader: box.key })
}

export type Identity = Awaited<ReturnType<typeof restoreIdentity>>

export async function epochIdentity(account: string, secret: Uint8Array): Promise<Identity> {
  if (secret.length !== 32 || !isValidClassicAddress(account)) throw new Error('Invalid epoch')
  const key = (role: 'box' | 'sign') => new Uint8Array(hkdfSync('sha256', secret, '',
    'XAVUO/testnet/v3/' + account + '/' + role, 32))
  const signing = await pair(key('sign'), 'sign')
  const box = await pair(key('box'), 'box')
  const card = Object.freeze({ account, signing: signing.x, encryption: box.x })
  return Object.freeze({ card, signer: signing.key, reader: box.key })
}
