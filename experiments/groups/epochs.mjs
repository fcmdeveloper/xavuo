// Offline MLS worker. Inputs contain MLS material only. No wallet, PIN or network APIs.
import * as m from 'ts-mls'
import { applyRemoval, remove, encodeMessage, parse } from './group.mjs'
const bytes = (x) => new TextEncoder().encode(x)
const text = (x) => new TextDecoder('utf-8', { fatal: true }).decode(x)
const bin = (x) => Uint8Array.from(atob(x), (c) => c.charCodeAt(0))
const b64 = (x) => btoa(Array.from(x, (b) => String.fromCharCode(b)).join(''))
function check(x) {
  if (!x) throw Error('MLS context mismatch')
}
function unpack(dec, enc, x) {
  const raw = bin(x)
  check(raw.length <= 65536)
  const v = m.decode(dec, raw, 65536)
  check(v && b64(m.encode(enc, v)) === x)
  return v
}
const kp = (x) => unpack(m.keyPackageDecoder, m.keyPackageEncoder, x)
const credential = (leaf) => text(leaf.credential.identity)
const pack = (state) => b64(m.encode(m.clientStateEncoder, state))
export async function operate(q) {
  const cipherSuite = await m.getCiphersuiteImpl('MLS_128_DHKEMX25519_AES128GCM_SHA256_Ed25519')
  if (q.op === 'package') {
    const p = await m.generateKeyPackage({
      credential: { credentialType: m.defaultCredentialTypes.basic, identity: bytes(q.me) },
      cipherSuite,
    })
    return {
      pub: b64(m.encode(m.keyPackageEncoder, p.publicPackage)),
      priv: b64(m.encode(m.privateKeyPackageEncoder, p.privatePackage)),
    }
  }
  const packages = q.packages.map(kp)
  const pins = new Map(packages.map((x) => [credential(x.leafNode), b64(x.leafNode.signaturePublicKey)]))
  check(pins.size === packages.length && packages.length >= 2 && packages.length <= 12 && pins.has(q.me))
  check(
    packages.every((x, i) => credential(x.leafNode) === q.people[i]) && q.people.length === packages.length
  )
  const pinned = (l) =>
    l.credential.credentialType === m.defaultCredentialTypes.basic &&
    pins.get(credential(l)) === b64(l.signaturePublicKey)
  const context = {
    cipherSuite,
    clientConfig: {
      keyRetentionConfig: { ...m.defaultKeyRetentionConfig, retainKeysForEpochs: 0 },
      lifetimeConfig: m.defaultLifetimeConfig,
      paddingConfig: { kind: 'padUntilLength', padUntilLength: 176 },
      keyPackageEqualityConfig: m.defaultKeyPackageEqualityConfig,
    },
    authService: {
      batchSize: 16,
      async validateCredentialBatch(b) {
        return b.flat().every(pinned) ? { kind: 'ok' } : { kind: 'error', error: 'Unverified' }
      },
    },
  }
  let state, packet
  const mine = packages.find((x) => credential(x.leafNode) === q.me)
  const owner = q.people[0] === q.me
  const validate = (s, people) => {
    const all = m.getGroupMembers(s)
    check(
      b64(s.groupContext.groupId) === q.group &&
        s.groupContext.cipherSuite === 1 &&
        credential(m.getOwnLeafNode(s)) === q.me &&
        credential(m.getLeafNodeAt(s, 0)) === q.people[0] &&
        all.length === people.length &&
        all.every(pinned) &&
        people.every((a) => all.some((l) => credential(l) === a))
    )
  }
  if (q.op === 'create' || q.op === 'join') {
    const priv = unpack(m.privateKeyPackageDecoder, m.privateKeyPackageEncoder, q.priv)
    if (q.op === 'create') {
      check(owner)
      state = await m.createGroup({
        context,
        groupId: bin(q.group),
        keyPackage: mine,
        privateKeyPackage: priv,
      })
      const extraProposals = []
      for (const keyPackage of packages.slice(1))
        extraProposals.push(await m.processKeyPackage({ context, state, keyPackage }))
      const change = await m.createCommit({ context, state, extraProposals, ratchetTreeExtension: true })
      state = change.newState
      packet = b64(encodeMessage(change.welcome))
    } else {
      check(!owner)
      const welcome = parse(bin(q.packet))
      check(welcome.wireformat === m.wireformats.mls_welcome)
      state = await m.joinGroup({ context, welcome: welcome.welcome, keyPackage: mine, privateKeys: priv })
    }
    check(state.groupContext.epoch === 1n)
  } else {
    state = unpack(m.clientStateDecoder, m.clientStateEncoder, q.state)
    validate(state, q.people)
    check(String(state.groupContext.epoch) === q.epoch)
    if (q.op === 'seal') {
      const sent = await m.createApplicationMessage({ context, state, message: bytes(q.body) })
      return { state: pack(sent.newState), wire: b64(encodeMessage(sent.message)) }
    }
    if (q.op === 'open') {
      const message = parse(bin(q.wire))
      check(message.wireformat === m.wireformats.mls_private_message)
      const result = await m.processMessage({ context, state, message, callback: () => 'reject' })
      check(
        result.kind === 'applicationMessage' &&
          credential(m.getLeafNodeAt(state, result.senderLeafIndex)) === q.sender
      )
      return { state: pack(result.newState), body: text(result.message) }
    }
    check(q.removed !== q.people[0] && q.removed !== q.me && pins.has(q.removed))
    const removed = state.ratchetTree.findIndex((n) => n?.leaf && credential(n.leaf) === q.removed) / 2
    check(Number.isInteger(removed) && removed > 0)
    if (q.op === 'remove' && owner) {
      const change = await remove(context, state, removed)
      state = change.newState
      packet = b64(encodeMessage(change.commit))
    } else {
      check(q.op === 'advance' && !owner)
      state = await applyRemoval(context, state, bin(q.packet), removed)
    }
    check(state.groupContext.epoch === BigInt(q.epoch) + 1n)
  }
  validate(
    state,
    q.people.filter((a) => a !== q.removed)
  )
  const historyKey = await m.mlsExporter(
    state.keySchedule.exporterSecret,
    'XAVUO Testnet local history',
    bytes(q.me),
    32,
    cipherSuite
  )
  return { state: pack(state), epoch: String(state.groupContext.epoch), historyKey: b64(historyKey), packet }
}
