/**
 * Which bundled photo a shop gets when it has none of its own.
 *
 * ── Why this is its own module ──────────────────────────────────────
 * The operator sent a screenshot of eight groomer cards, six of them wearing
 * the identical white dog. Shop cards carry their own Google photo when one
 * exists — 283 do — but 20 of 48 groomers had none, and the fallback was a
 * single bundled image per category.
 *
 * Three bundled shots per category were already built and registered in
 * `local-image-variants.ts`. Nothing distributed them.
 *
 * It lives here, not in `api.ts`, so the rule can be tested: `api.ts` imports
 * `@/data/products` and friends, which only resolve through the Vite alias,
 * so a `node --test` run cannot load it. Same split as `store_names.py` on
 * the collector side.
 */
import type { StoreCategory } from '../types/index.ts'

/**
 * The bundled photos per category, in the order a slot number maps to them.
 *
 * These are the .jpg masters; `asset()` in api.ts resolves the .webp variant
 * the browser actually fetches, so nothing here may hard-code a width.
 */
export const STORE_IMAGE_POOLS: Record<StoreCategory, string[]> = {
  shop: [
    'images/stores/shop-1.jpg',
    'images/stores/shop-2.jpg',
    'images/stores/shop-3.jpg',
  ],
  vet: [
    'images/stores/vet-2.jpg',
    'images/stores/vet-3.jpg',
    'images/stores/generated/vet-a.jpg',
    'images/stores/generated/vet-b.jpg',
    'images/stores/generated/vet-c.jpg',
  ],
  groomer: [
    'images/stores/groomer-1.jpg',
    'images/stores/generated/groomer-a.jpg',
    'images/stores/generated/groomer-b.jpg',
  ],
  shelter: [
    'images/stores/shelter-1.jpg',
    'images/stores/shelter-2.jpg',
    'images/stores/generated/shelter-a.jpg',
  ],
  boarding: [
    'images/stores/shop-2.jpg',
    'images/stores/generated/boarding-a.jpg',
    'images/stores/generated/boarding-b.jpg',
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
