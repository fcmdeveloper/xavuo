// Isolated Testnet experiment. This module never opens a network connection.
const randomBytes = (n) => globalThis.crypto.getRandomValues(new Uint8Array(n))
const utf8 = new TextEncoder()
const contains = (data, query) =>
  data.some((v, i) => v === query[0] && query.every((b, j) => data[i + j] === b))
import {
  createGroup,
  createCommit,
  createApplicationMessage,
  generateKeyPackage,
  processKeyPackage,
  joinGroup,
  getCiphersuiteImpl,
  processMessage,
  encode,
  decode,
  mlsMessageEncoder,
  mlsMessageDecoder,
  clientStateDecoder,
  clientStateEncoder,
  defaultProposalTypes,
  defaultCredentialTypes,
  getLeafNodeAt,
  wireformats,
  protocolVersions,
  getGroupMembers,
  defaultPaddingConfig,
  defaultKeyPackageEqualityConfig,
  defaultKeyRetentionConfig,
  defaultLifetimeConfig,
} from 'ts-mls'

export const encodeMessage = (m) => encode(mlsMessageEncoder, m)
export function parse(bytes) {
  const msg = decode(mlsMessageDecoder, bytes, 8192)
  const canonical = msg && encodeMessage(msg)
  if (!canonical || canonical.length !== bytes.length || !canonical.every((b, i) => bytes[i] === b))
    throw Error('Invalid MLS frame')
  return msg
}
export function snapshot(state) {
  const bytes = encode(clientStateEncoder, state)
  try {
    return decode(clientStateDecoder, Uint8Array.from(bytes))
  } finally {
    bytes.fill(0)
  }
}
export async function participant(context) {
  return generateKeyPackage({
    credential: { credentialType: defaultCredentialTypes.basic, identity: randomBytes(16) },
    cipherSuite: context.cipherSuite,
  })
}
const fingerprint = (key) => Array.from(key, (x) => x.toString(16).padStart(2, '0')).join('')
export async function setup(deliverWelcome = (bytes) => bytes) {
  const approved = new Map()
  const context = {
    cipherSuite: await getCiphersuiteImpl('MLS_128_DHKEMX25519_AES128GCM_SHA256_Ed25519'),
    clientConfig: {
      keyRetentionConfig: { ...defaultKeyRetentionConfig, retainKeysForEpochs: 0 },
      lifetimeConfig: defaultLifetimeConfig,
      paddingConfig: defaultPaddingConfig,
      keyPackageEqualityConfig: defaultKeyPackageEqualityConfig,
    },
    authService: {
      batchSize: 16,
      async validateCredentialBatch(batches) {
        for (const { credential, signaturePublicKey } of batches.flat()) {
          if (
            credential.credentialType !== defaultCredentialTypes.basic ||
            approved.get(fingerprint(credential.identity)) !== fingerprint(signaturePublicKey)
          )
            return { kind: 'error', error: 'Unverified member' }
        }
        return { kind: 'ok' }
      },
    },
  }
  // In-memory pins for three generated test participants, never trust keys supplied by the network.
  const [owner, reader, guest] = await Promise.all([
    participant(context),
    participant(context),
    participant(context),
  ])
  for (const {
    publicPackage: { leafNode: leaf },
  } of [owner, reader, guest])
    approved.set(fingerprint(leaf.credential.identity), fingerprint(leaf.signaturePublicKey))
  const state = await createGroup({
    context,
    groupId: randomBytes(16),
    keyPackage: owner.publicPackage,
    privateKeyPackage: owner.privatePackage,
  })
  const proposals = []
  for (const member of [reader, guest]) {
    const message = {
      wireformat: wireformats.mls_key_package,
      version: protocolVersions.mls10,
      keyPackage: member.publicPackage,
    }
    const kp = parse(encodeMessage(message)).keyPackage
    proposals.push(await processKeyPackage({ context, state, keyPackage: kp }))
  }
  const admission = await createCommit({
    context,
    state,
    extraProposals: proposals,
    ratchetTreeExtension: true,
  })
  const welcome = encodeMessage(admission.welcome)
  const join = async (member) =>
    joinGroup({
      context,
      welcome: parse(deliverWelcome(welcome)).welcome,
      keyPackage: member.publicPackage,
      privateKeys: member.privatePackage,
    })
  const [b, c] = await Promise.all([join(reader), join(guest)])
  const a = admission.newState
  if (getGroupMembers(a).length !== 3 || b.privatePath.leafIndex !== 1 || c.privatePath.leafIndex !== 2)
    throw Error('Unexpected membership')
  return {
    context,
    a,
    b,
    c,
    sizes: { welcome: welcome.length, admission: encodeMessage(admission.commit).length },
  }
}
export async function remove(context, state, removed = 2) {
  if (state.privatePath.leafIndex !== 0 || removed === 0) throw Error('Only owner can remove')
  getLeafNodeAt(state, removed)
  return createCommit({
    context,
    state,
    extraProposals: [{ proposalType: defaultProposalTypes.remove, remove: { removed } }],
  })
}
export async function applyRemoval(context, state, raw, expected = 2) {
  const change = await processMessage({
    context,
    state,
    message: parse(raw),
    callback: (action) => {
      if (action.kind !== 'commit' || action.senderLeafIndex !== 0 || action.proposals.length !== 1)
        return 'reject'
      const proposal = action.proposals[0].proposal
      return proposal.proposalType === defaultProposalTypes.remove &&
        proposal.remove.removed === expected &&
        expected !== 0
        ? 'accept'
        : 'reject'
    },
  })
  if (
    change.kind !== 'newState' ||
    change.actionTaken !== 'accept' ||
    change.newState.groupContext.epoch !== state.groupContext.epoch + 1n
  )
    throw Error('Rejected commit')
  return change.newState
}
export async function post(context, state, text) {
  if (state.privatePath.leafIndex !== 0) throw Error('Owner announcements only')
  const message = utf8.encode(JSON.stringify(['announcements', text]))
  const sent = await createApplicationMessage({ context, state, message })
  const data = encodeMessage(sent.message)
  if (data.length > 1019 || contains(data, utf8.encode(text))) throw Error('Memo')
  return { state: sent.newState, data }
}
export async function read(context, state, data) {
  const message = parse(data)
  if (message.wireformat !== wireformats.mls_private_message) throw Error('Private message expected')
  const received = await processMessage({ context, state, message, callback: () => 'reject' })
  if (received.kind !== 'applicationMessage' || received.senderLeafIndex !== 0)
    throw Error('Not an owner publication')
  const [channel, text] = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(received.message))
  if (channel !== 'announcements' || typeof text !== 'string') throw Error('Wrong channel')
  return { state: received.newState, text }
}
