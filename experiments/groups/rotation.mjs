import { setup, read, post, remove, applyRemoval, encodeMessage, snapshot } from './group.mjs'
import { getGroupMembers } from 'ts-mls'

function check(result) {
  if (!result) throw Error('MLS test failed')
}
async function denied(action) {
  try {
    await action()
  } catch {
    return
  }
  throw Error('Unexpected access')
}

// This diagnostic has no inputs. Each run uses three new lab identities in memory.
// Only the final result is displayed. No profile, personal message or wallet is involved.
export async function rotationCheck() {
  const { context, a, b, c } = await setup()
  const before = await post(context, a, 'Testnet · old epoch')
  const first = await read(context, b, before.data)
  const guest = await read(context, c, before.data)
  check(first.text === 'Testnet · old epoch' && guest.text === first.text)
  await denied(() => read(context, snapshot(first.state), before.data))
  const change = await remove(context, snapshot(before.state))
  const other = await remove(context, snapshot(before.state))
  const commit = encodeMessage(change.commit)
  const retained = await applyRemoval(context, snapshot(first.state), commit)
  check(
    getGroupMembers(retained).length === 2 &&
      retained.groupContext.epoch === first.state.groupContext.epoch + 1n
  )
  check(
    retained.keySchedule.epochAuthenticator.every(
      (v, i) => change.newState.keySchedule.epochAuthenticator[i] === v
    )
  )
  check(
    !guest.state.keySchedule.epochAuthenticator.every(
      (v, i) => retained.keySchedule.epochAuthenticator[i] === v
    )
  )
  await denied(() => applyRemoval(context, snapshot(retained), encodeMessage(other.commit)))
  const after = await post(context, change.newState, 'Testnet · new epoch')
  check((await read(context, snapshot(retained), after.data)).text === 'Testnet · new epoch')
  await denied(() => read(context, snapshot(guest.state), after.data))
  await denied(async () => {
    const removed = await applyRemoval(context, snapshot(guest.state), commit)
    await read(context, removed, after.data)
  })
  return 'mls-ok'
}
