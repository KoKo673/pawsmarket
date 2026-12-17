/**
 * A search results page must not show the same photo six times.
 *
 * The operator sent a screenshot of exactly that: eight groomer cards, six of
 * them wearing the identical hairless dog. Shop cards now carry their own
 * Google photo when one exists, but 20 of 48 groomers had none, and the
 * fallback was a single harvested stock photo per category.
 *
 * The operator's rule: only the photos we generated (`public/images/stores/
 * generated/`), no photo repeating on neighbouring cards, nothing ugly.
 * `STORE_IMAGE_POOLS` now holds generated-only pools, several per category.
 *
 * These tests pin the distribution and the stability it needs: the same shop
 * must keep the same photo across searches, and a list of shops must spread
 * across the pool instead of piling onto one slot.
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  fallbackImagePath as fallbackImage,
  isGeneratedStoreImage,
  storeImagePath,
  STORE_IMAGE_POOLS,
} from './store-image-fallback.ts'

test('every service category has more than one bundled photo', () => {
  for (const [cat, pool] of Object.entries(STORE_IMAGE_POOLS)) {
    assert.ok(pool.length >= 2,
      `${cat} has ${pool.length} fallback image(s); one is what produced six identical cards`)
  }
})

test('the pools hold only generated art — never a harvested photo or a rejected one', () => {
  // The rejected generations are ugly or off-topic: a restraint arm, a row
  // of numbered doors, jars of nuts. The harvested shots are not ours.
  const banned = /(?:^|\/)(?:groomer|shop-a|shelter-a)\.jpg$|images\/stores\/(?:shop-[123]|vet-[23]|groomer-1|shelter-[12])\.jpg$/
  for (const [cat, pool] of Object.entries(STORE_IMAGE_POOLS)) {
    for (const path of pool) {
      assert.match(path, /^images\/stores\/generated\//,
        `${cat} still points at a non-generated photo: ${path}`)
      assert.ok(!banned.test(path), `${cat} still points at a rejected photo: ${path}`)
    }
  }
})

test('a stock generated path stored on a row is not treated as the shop’s own photo', () => {
  // 345 production rows carry these from the old scheme; they must be
  // re-dealt by id instead of pinned to whichever image they were given.
  assert.equal(isGeneratedStoreImage('images/stores/generated/groomer-a.jpg'), true)
  assert.equal(isGeneratedStoreImage('/images/stores/generated/shop-a.jpg'), true)
  assert.equal(isGeneratedStoreImage('images/stores/real/abc.jpg'), false)
  assert.equal(isGeneratedStoreImage(null), false)

  // A real photo is kept; a generated one falls to the pool.
  assert.equal(storeImagePath('groomer', 40, 'images/stores/real/abc.jpg'), 'images/stores/real/abc.jpg')
  assert.equal(storeImagePath('groomer', 40, 'images/stores/generated/groomer-a.jpg'), fallbackImage('groomer', 40))
  assert.equal(storeImagePath('groomer', 40, null), fallbackImage('groomer', 40))
})

test('a pool of shops spreads across its images, not onto one', () => {
  // The real ids of the 20 photo-less groomers live in production.
  const ids = [40, 42, 43, 10008, 10009, 10010, 10012, 10014, 10184, 10212,
               10384, 10430, 10451, 10460, 10468, 10639, 10665, 10693, 10712, 10731]
  const seen = new Set(ids.map(id => fallbackImage('groomer', id)))
  assert.equal(seen.size, STORE_IMAGE_POOLS.groomer.length,
    'every distinct fallback image should be in use across twenty shops')
})

test('the same shop keeps the same photo', () => {
  for (const id of [40, 10014, 10693]) {
    assert.equal(fallbackImage('groomer', id), fallbackImage('groomer', id))
  }
})

test('the slot is keyed on the id, not on position in the list', () => {
  // Two shops that swap places in the sort must not swap pictures. This is
  // why the hash takes the id: an index slot would make a shop wear a
  // different photo on every radius change.
  const a = fallbackImage('vet', 480)
  const b = fallbackImage('vet', 481)
  assert.equal(fallbackImage('vet', 480), a)
  assert.equal(fallbackImage('vet', 481), b)
})
