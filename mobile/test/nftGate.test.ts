import test from 'node:test'
import assert from 'node:assert/strict'
import { decode } from 'ripple-binary-codec'
import { gateTrial } from '../lab/nft-gate.mjs'

test('NFT transfer closes both directions and retry; historical access and removal survive', async () => {
  await gateTrial(async (a, b, taxon) => {
    const holders = new Map<string, string>()
    let height = 100,
      gifts = 0
    const events: string[] = []
    return {
      async mint() {
        const id = String(holders.size + 1).padStart(64, '0')
        holders.set(id, a.account)
        height++
        return id
      },
      async give(p, q, id) {
        assert.equal(holders.get(id), p.account)
        holders.set(id, q.account)
        height += 2
        gifts++
      },
      async context() {
        return { ledger: height, sequence: height, fee: '10' }
      },
      async call(cmd, { account, ledger_index }) {
        assert.equal(cmd, 'account_nfts')
        assert.ok(account === a.account || account === b.account)
        return {
          account,
          ledger_index,
          validated: true,
          account_nfts: [...holders]
            .filter(([, owner]) => owner === account)
            .map(([NFTokenID]) => ({ NFTokenID, Issuer: a.account, NFTokenTaxon: taxon })),
        }
      },
      async publish({ blob, hash }, action) {
        events.push(action)
        const { Amount, ...body } = decode(blob)
        return {
          validated: true,
          hash,
          ledger_index: ++height,
          tx_json: { ...body, DeliverMax: Amount },
          meta: { delivered_amount: Amount, TransactionIndex: 0, TransactionResult: 'tesSUCCESS' },
        }
      },
      async finish() {
        assert.deepEqual(events, ['invite', 'accept', 'post', 'remove'])
        assert.equal(gifts, 2)
      },
    }
  })
})
