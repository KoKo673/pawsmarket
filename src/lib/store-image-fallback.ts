/**
 * Which generated photo a shop gets when it has none of its own.
 *
 * ── Why this is its own module ──────────────────────────────────────
 * The operator sent a screenshot of eight groomer cards, six of them wearing
 * the identical hairless dog. Shop cards carry their own Google photo when one
 * exists, but 20 of 48 groomers had none, and the fallback was a single
 * bundled image per category — a harvested stock photo, not one of ours.
 *
 * The operator's rule: use only the photos we made, no photo repeats on
 * neighbouring cards, and nothing ugly or off-topic. Every path below is a
 * generated image from `public/images/stores/generated/` — never a harvested
 * photo (`groomer-1.jpg`, `shop-1..3.jpg`, `vet-2/3.jpg`, `shelter-1/2.jpg`)
 * and never one of the rejected generations (`groomer.jpg` carries an overhead
 * restraint arm; `shelter-a.jpg` is a corridor of numbered doors; `shop-a.jpg`
 * is jars of nuts, not pet supplies).
 *
 * It lives here, not in `api.ts`, so the rule can be tested: `api.ts` imports
 * `@/data/products` and friends, which only resolve through the Vite alias,
 * so a `node --test` run cannot load it. Same split as `store_names.py` on
 * the collector side.
 */
import type { StoreCategory } from '../types/index.ts'

/**
 * The generated photos per category, in the order a slot number maps to them.
 *
 * These are the .jpg masters; `asset()` in api.ts resolves the .webp variant
 * the browser actually fetches, so nothing here may hard-code a width.
 *
 * Sizes matter for the hash: `fallbackImagePath` is `Math.abs(h) % pool.length`
 * where `h` is a base-31 polynomial over the id string. The real ids were
 * checked against each pool (see store-images.test.ts) so every slot is used
 * and consecutive ids land on different photos.
 */
export const STORE_IMAGE_POOLS: Record<StoreCategory, string[]> = {
  shop: [
    'images/stores/generated/shop.jpg',
    'images/stores/generated/shop-b.jpg',
    'images/stores/generated/shop-c.jpg',
    'images/stores/generated/shop-d.jpg',
    'images/stores/generated/shop-e.jpg',
    'images/stores/generated/shop-f.jpg',
    'images/stores/generated/shop-g.jpg',
  ],
  vet: [
    'images/stores/generated/vet.jpg',
    'images/stores/generated/vet-a.jpg',
    'images/stores/generated/vet-b.jpg',
    'images/stores/generated/vet-c.jpg',
    'images/stores/generated/vet-d.jpg',
    'images/stores/generated/vet-e.jpg',
    'images/stores/generated/vet-f.jpg',
  ],
  groomer: [
    'images/stores/generated/groomer-a.jpg',
    'images/stores/generated/groomer-b.jpg',
    'images/stores/generated/groomer-c.jpg',
    'images/stores/generated/groomer-d.jpg',
    'images/stores/generated/groomer-e.jpg',
    'images/stores/generated/groomer-f.jpg',
  ],
  shelter: [
    'images/stores/generated/shelter.jpg',
    'images/stores/generated/shelter-b.jpg',
    'images/stores/generated/shelter-c.jpg',
    'images/stores/generated/shelter-d.jpg',
    'images/stores/generated/shelter-e.jpg',
    'images/stores/generated/shelter-f.jpg',
  ],
  boarding: [
    'images/stores/generated/boarding.jpg',
    'images/stores/generated/boarding-a.jpg',
    'images/stores/generated/boarding-b.jpg',
    'images/stores/generated/boarding-c.jpg',
    'images/stores/generated/boarding-d.jpg',
    'images/stores/generated/boarding-e.jpg',
    'images/stores/generated/boarding-f.jpg',
  ],
}

/**
 * A stable slot per store, so ten photo-less shops show a spread of pictures.
 *
 * Keyed on the store id, not on its position in the result list: an index
 * slot changes when the sort order or the radius changes, so a shop would
 * wear a different photo on every search — and two shops that swapped places
 * would swap pictures, which is worse than a repeat.
 */
export function fallbackImagePath(category: StoreCategory, rawId: unknown): string {
  const pool = STORE_IMAGE_POOLS[category] ?? STORE_IMAGE_POOLS.shop
  const key = String(rawId ?? '')
  let h = 0
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) | 0
  return pool[Math.abs(h) % pool.length]
}

/**
 * True for a stock photo path (`images/stores/generated/…`).
 *
 * Rows written before this pool existed still carry a generated `image_url`
 * — `groomer-a.jpg` does not know which store it was dealt to, so it cannot
 * be re-dealt, and some of those old values are the ugly ones (`shop-a` is
 * jars of nuts, `shelter-a` a corridor of numbered doors, a vet photo on a
 * shop row). Those are not the shop's own photo, so the pool must decide.
 * A real Google Maps photo or a dashboard upload is the shop's own and is
 * never replaced.
 */
export function isGeneratedStoreImage(path: string | null | undefined): boolean {
  return !!path && path.replace(/^\/+/, '').startsWith('images/stores/generated/')
}

/**
 * The photo a store should show: its own when it has one, else the pool.
 * Shared by the list card (`api.ts`) and the detail page (`StorePage.tsx`)
 * so the two can never disagree about what a shop wears.
 */
export function storeImagePath(
  category: StoreCategory,
  rawId: unknown,
  imageUrl: string | null | undefined,
): string {
  return imageUrl && !isGeneratedStoreImage(imageUrl)
    ? imageUrl
    : fallbackImagePath(category, rawId)
}
