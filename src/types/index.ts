/**
 * PawsMarket domain types
 * ───────────────────────
 * Mirrors the Flask + PostGIS API contract. `GeoPoint` maps 1:1 to a
 * PostGIS geography column; listings always carry a point so the backend
 * can run ST_DWithin radius queries (`/api/stores/nearby?lat&lng&radius`).
 */

/** WGS84 coordinate pair (PostGIS `geography(Point, 4326)`). */
export interface GeoPoint {
  lat: number
  lng: number
}

export type ListingKind = 'pet' | 'product' | 'store'

export type Species = 'dog' | 'cat' | 'rabbit' | 'bird' | 'fish' | 'small' | 'other'

export type ProductCategory = 'food' | 'toy' | 'health' | 'accessories' | 'grooming'

// The four service categories are پناهگاه / پانسیون / آرایشگاه / دامپزشکی.
// 'cafe' is gone: no fetch script produces it and production has zero
// rows, so it was a value the type allowed and nothing could create.
export type StoreCategory = 'shop' | 'vet' | 'groomer' | 'shelter' | 'boarding'

/** Categorical medical flags shown on pet detail cards. */
export type MedicalFlag = 'vaccinated' | 'sterilized' | 'microchipped' | 'needs-care' | 'checkup-due'

/** Fields every listing shares. */
export interface BaseListing {
  id: string
  kind: ListingKind
  name: string
  description: string
  /** Local `/images/listings/…` paths (bundled — no runtime CDN dependency). */
  images: string[]
  location: GeoPoint
  address: string
  createdAt: string // ISO 8601
}

export interface PetListing extends BaseListing {
  kind: 'pet'
  species: Species
  /**
   * Optional because the social API never asks for these — showing a made-up
   * value ("۱ سال", "نر") for a profile whose owner entered nothing is worse
   * than showing nothing. Absent = not stated.
   */
  breed?: string
  /** Age in months — stored as an int for easy API math. */
  ageMonths?: number
  gender?: 'male' | 'female'
  /** Sale price in USD. `0` + `adoptable: true` = shelter adoption. */
  price: number
  /** Explicitly flagged available for adoption; not inferred from price. */
  adoptable?: boolean
  medical: MedicalFlag[]
  ownerName?: string
}

export interface ProductListing extends BaseListing {
  kind: 'product'
  category: ProductCategory
  price: number
  brand: string
  /**
   * Optional for the same reason as `opensAt`: it defaulted to `true`, so
   * any product whose source omitted the field advertised itself as
   * «موجود». Unknown is not in stock.
   */
  inStock?: boolean
  /** Store the product is sold at (display name only — join done server-side). */
  storeName: string
  /** شناسه‌ی namespaced فروشگاه (store:3) برای پیمایش به جزئیات فروشگاه */
  storeId?: string
  /**
   * Live figures from the marketplace listing (scripts/enrich_digikala.py).
   *
   * `rating` is 0–5 with the review count beside it, which is what makes a
   * rating evidence rather than a number. `priceLow30d` is the point of the
   * whole enrichment: it lets the card say whether today's price is actually
   * a good one, which no other pet marketplace in Iran shows.
   * All optional — a product with no marketplace match simply omits them.
   */
  rating?: number
  ratingCount?: number
  priceLow30d?: number
  priceHigh30d?: number
  /**
   * The marketplace's own current price for the listing the history belongs
   * to. Needed because `price` is THIS shop's price: without this there is no
   * way to tell whether the two are even the same offer, and a 30-day low
   * belonging to a different seller would be reported as this shop's bargain.
   */
  digikalaPrice?: number
  discountPct?: number
  seller?: string
  productUrl?: string
}

export interface StoreListing extends BaseListing {
  kind: 'store'
  category: StoreCategory
  /** 0–5, one decimal. 0 = هنوز امتیازی ثبت نشده. */
  rating: number
  reviewCount: number
  /**
   * Opening hours, 24h local time, e.g. `"09:00"`. **Optional on purpose.**
   *
   * These used to be required, and the adapter filled the gap with '09:00'
   * and '21:00', so a store that had never supplied hours printed
   * «۹:۰۰ تا ۲۱:۰۰» as if someone had told us. The type made that the easy
   * thing to do: a missing value could not be represented, so it had to
   * become a number. Absent now means absent, and the UI says «ثبت نشده».
   */
  opensAt?: string
  closesAt?: string
  /** Empty string = فروشگاه شماره‌ی تماس ثبت‌نشده دارد. */
  phone: string
  /**
   * حوزه‌های فعالیت/کالاهای عرضه‌شده (از سایت یا OSM استخراج‌شده).
   * Also searched: a visitor types «واکسیناسیون», not the «vet» code.
   */
  categories?: string[]
}

export type Listing = PetListing | ProductListing | StoreListing

/** A listing decorated with its distance from the search origin (km). */
export type ListingWithDistance = Listing & { distanceKm: number }

/* ── Search / filter contract (query params on /api calls) ────────── */

export type SortOption = 'distance' | 'price-asc' | 'price-desc' | 'newest'

export interface Filters {
  /** Free-text keyword (name/brand/breed match). */
  query: string
  /** Radius of the geo query in kilometers. */
  radiusKm: number
  /** Inclusive price bounds (USD). */
  priceRange: [number, number]
  /** Active listing kinds; empty = all. */
  kinds: ListingKind[]
  /** Active species; empty = all. Applies to pet listings only. */
  species: Species[]
  /**
   * Active product/store categories (e.g. `food`, `vet`, `groomer`).
   * Empty = all. When set, pet listings are excluded — a "Cat Food"
   * chip should never show a cat for sale.
   */
  categories: (ProductCategory | StoreCategory)[]
  sort: SortOption
}

/** Payload the Add wizard POSTs (files are uploaded as multipart separately). */
export type NewListingDraft =
  | Omit<PetListing, 'id' | 'createdAt' | 'images'> & { images: string[] }
  | Omit<ProductListing, 'id' | 'createdAt' | 'images'> & { images: string[] }
