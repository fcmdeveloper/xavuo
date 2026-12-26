import assert from 'node:assert/strict'
import test from 'node:test'
import { avatarSession, resetAvatars } from '../src/avatarCache.ts'
import { cachedThumbnail, thumbnailFor } from '../src/ipfs.ts'
import { selectRuntime } from '../src/realms.ts'
import type { Profile } from '../src/core.ts'

const path = 'Qm' + 'A'.repeat(44)
const jpeg = 'data:image/jpeg;base64,AAAA'
const active = () => true
const token = { id: 'A'.repeat(64), issuer: 'fixture', ipfs: path }

test('verified avatar display is bounded, replaces changes and never extends a stale read', () => {
  resetAvatars()
  const { verified, published } = avatarSession()
  verified.remember('a', token, 100)
  assert.equal(verified.get('a', 100), token)
  assert.equal(verified.get('other', 100), undefined)
  assert.equal(verified.get('a', 300099), token)
  assert.equal(verified.get('a', 300100), undefined)
  verified.remember('a', token, 100)
  assert.equal(verified.get('a', 99), undefined)
  verified.remember('a', token)
  verified.remember('a', undefined)
  assert.equal(verified.get('a'), undefined)
  published.remember('b', { sequence: 1, token, locator: token.id })
  assert.equal(published.get('b')?.token, token)
  published.remember('b', { sequence: 2, locator: '0'.repeat(64) })
  assert.equal(published.get('b')?.token, undefined)
  for (let i = 0; i <= 128; i++) verified.remember(String(i), token)
  assert.equal(verified.get('0'), undefined)
  assert.equal(verified.get('128'), token)
})

test('first paint reuses IPFS thumbnails, coalesces downloads and separates changed content', async () => {
  resetAvatars()
  let downloads = 0
  const load = async () => {
    downloads++
    return jpeg
  }
  const once = thumbnailFor(path, load, active)
  assert.equal(once, thumbnailFor(path, load, active))
  assert.equal(await once, jpeg)
  assert.equal(cachedThumbnail(path), jpeg)
  assert.equal(cachedThumbnail(path + '/new'), undefined)
  assert.equal(await thumbnailFor(path, load, active), jpeg)
  assert.equal(downloads, 1)
  assert.equal(await thumbnailFor(path + '/new', load, active), jpeg)
  assert.equal(downloads, 2)
})

test('wallet, network and lock transitions clear all hints and ignore pending downloads', async () => {
  const fixture = { account: 'one' } as Profile
  selectRuntime(fixture)
  for (const next of [{ ...fixture, account: 'two' }, { ...fixture, account: 'two', mainnet: true as const }, undefined]) {
    const previous = avatarSession()
    previous.verified.remember('a', token)
    previous.published.remember('b', { sequence: 1, token, locator: token.id })
    await thumbnailFor(path, async () => jpeg, active)
    const pending = thumbnailFor(path + '/pending', async () => jpeg, active)
    selectRuntime(next)
    assert.notEqual(avatarSession(), previous)
    assert.equal(await pending, undefined)
    assert.equal(cachedThumbnail(path), undefined)
    assert.equal(cachedThumbnail(path + '/pending'), undefined)
    assert.equal(avatarSession().published.get('b'), undefined)
    assert.equal(avatarSession().verified.get('a'), undefined)
  }
})
