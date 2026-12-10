/**
 * فروشگاه — محصولات، سبد، سفارش.
 *
 * Separate from `social-api` because the failure modes differ: a social
 * call failing means a missing like, a shop call failing means a customer
 * cannot pay. That one gets a message they can act on.
 */
import { getToken } from '@/lib/social-api'

const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '')

/**
 * The gateways the shop offers, in ONE place.
 *
 * It was a literal union in three files and an `<option>` list in two.
 * Adding Bale to the backend alone left the customer's only symptom a 422
 * from a field they never see — so the list lives here now and both
 * pickers map over it.
 *
 * `bale` behaves differently on purpose: it opens Bale's web client,
 * the buyer pays inside the messenger, and the confirmation arrives by
 * webhook rather than by the browser returning to us. No `Authority` or
 * `trackId` comes back, which is why OrderResultPage cannot infer it.
 */
export type GatewayName = 'zibal' | 'zarinpal' | 'bale' | 'nexpal'

export const GATEWAYS: ReadonlyArray<{ value: GatewayName; label: string }> = [
  { value: 'nexpal', label: 'نکس‌پال (کارت)' },
  { value: 'zibal', label: 'زیبال' },
  { value: 'zarinpal', label: 'زرین‌پال' },
  { value: 'bale', label: 'بله (کیف پول)' },
]

export interface ShopProduct {
  id: number
  slug: string
  name: string
  price_toman: number
  image: string | null
  source: string | null
  updated_at: string
  /**
   * The source's own rating, or `null` when none exists.
   *
   * `null` is not `0`. Roughly 60% of the catalogue has no rating at
   * all, and a card that shows «۰.۰» for those is telling the shopper
   * the product was rated badly when nobody rated it. The UI must render
   * nothing for null.
   */
  rating: number | null
  rating_count: number | null
  /**
   * The source's brand, or `null` when it publishes none.
   *
   * Measured 2026-11-17: digikala-mcp sends one on 94 of 94 rows; Torob
   * sends none at all. NULL is not 'متفرقه' — that is Digikala's own
   * miscellaneous bucket and is mapped to NULL on the way in, because a
   * brand filter where the biggest value means "no brand" is worse than
   * no filter.
   */
  brand: string | null
}

export interface SimilarProduct {
  id: number
  name: string
  price_toman: number
  image: string | null
}

export interface ShopProductDetail extends ShopProduct {
  available: boolean
  source_url: string | null
  /** How many shops the source says carry this item — null when unknown. */
  shop_count: number | null
  /** Empty is a valid answer; the page renders no section for it. */
  similar: SimilarProduct[]
}

export interface CartLine {
  id: number
  product_id: number
  name: string
  qty: number
  unit_price: number
  price_when_added: number
  price_changed: boolean
  line_total: number
}

export interface Cart {
  items: CartLine[]
  total_toman: number
}

export interface OrderSummary {
  id: number
  status: string
  total_toman: number
  created_at: string
  paid_at: string | null
  delivery_eta_days: number | null
  /** تاریخ هر مرحله. پیش از مهاجرت ۰۰۴۳ «آماده‌سازی» و «تحویل» نداشتند. */
  sourcing_at?: string | null
  shipped_at?: string | null
  delivered_at?: string | null
  tracking_code?: string | null
  tracking_carrier?: string | null
  /** از سرور، نه از مرورگر — فهرست و صفحهٔ جزئیات باید یک جواب بدهند. */
  can_repay?: boolean
  // No `delivery_slot`. It used to be here, matching a backend field that
  // was documented as a slot id from a `booking_slots` table no migration
  // ever created. The backend dropped it (app/routers/shop.py), so this
  // interface must not keep advertising it — a type that names a field the
  // server never sends is the kind of thing someone later reads and trusts.
}

export interface OrderDetail extends OrderSummary {
  contact_name: string
  /** جدا از `contact_name` — مهاجرت ۰۰۴۳. `null` برای سفارش‌های قدیمی. */
  contact_first_name?: string | null
  contact_last_name?: string | null
  contact_phone: string
  /** کد پستی ۱۰ رقمی، یا `null` برای سفارش پیش از ۰۰۴۳. */
  postal_code?: string | null
  province?: string | null
  city?: string | null
  address: string
  note: string | null
  items: { qty: number; unit_price: number; name: string }[]
  /** از سرور می‌آید، نه از مرورگر: قاعده یک‌جا تعریف می‌شود. */
  can_repay?: boolean
}

/** ستون‌های رهگیری (مهاجرت 0036). `null` یعنی ثبت نشده — و صفحه همان را
 *  می‌گوید، نه یک خط خالی که شبیه باگ است. */
export interface OrderTracking {
  shipped_at?: string | null
  tracking_code?: string | null
  tracking_carrier?: string | null
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getToken()
  let res: Response
  try {
    res = await fetch(`${API_BASE}${path}`, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...init.headers,
      },
    })
  } catch {
    throw new Error('اتصال به سرور برقرار نشد')
  }
  if (!res.ok) {
    let detail = 'مشکلی پیش آمد'
    try {
      const body = await res.json() as { detail?: unknown }
      const d = body?.detail
      if (typeof d === 'string') {
        // 4xx from the app's own handlers: a Persian sentence built for a
        // customer ("قیمت این محصولات تغییر کرده است…").
        detail = d
      } else if (Array.isArray(d) && typeof d[0]?.msg === 'string') {
        // FastAPI's 422 shape is an ARRAY of {loc, msg, type}. Passing it
        // straight to Error() stringifies to "[object Object]" — measured,
        // the customer saw exactly that when a phone number failed the
        // backend's format check after passing the client's length check.
        detail = d[0].msg
      } else if (typeof d === 'object' && d !== null) {
        // /health/deep answers {status, checks, reason}.
        const r = (d as { reason?: unknown }).reason
        if (typeof r === 'string') detail = r
      }
    } catch {
      /* non-JSON body */
    }
    throw new Error(detail)
  }
  return res.json() as Promise<T>
}

/**
 * Fetch JSON from the CDN door.
 *
 * Same contract as `request`, but the response carries
 * `text/javascript` (that is what makes Arvan cache it), so `res.json()`
 * is not used — the body is read as text and parsed here. Parsing is the
 * honest step: a malformed body raises instead of becoming `undefined`.
 */
async function cdnRequest<T>(path: string): Promise<T> {
  const token = getToken()
  const res = await fetch(`${API_BASE}${path}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    cache: 'default',
  })
  if (!res.ok) {
    throw new Error(`request failed: ${res.status}`)
  }
  const text = await res.text()

  // ── A 200 whose body is the SPA, not JSON ───────────────────────
  // Measured 2026-12-10: when this path is not served by the API, the
  // nginx fallback answers `/catalog/` with index.html — status 200,
  // content-type text/html, 6.9 KB. `JSON.parse` then throws, and
  // react-query's `retry: 1` fires a *second* request about a second
  // later. That second fetch is what the "site is slow" report looked
  // like in the network panel: two catalogue downloads, neither usable.
  //
  // Checking the type first turns it into one clear error. It is also
  // marked non-retryable, because the server will answer identically.
  const ct = res.headers.get('content-type') || ''
  if (ct.includes('text/html')) {
    const err = new Error(
      `catalog door answered HTML, not JSON (${path}) — the API route is ` +
      'not mounted at this path')
    ;(err as Error & { permanent?: boolean }).permanent = true
    throw err
  }
  try {
    return JSON.parse(text) as T
  } catch {
    throw new Error(
      `catalog door returned a body that is not JSON (${path}), ${text.length} bytes`)
  }
}

export const shopApi = {
  /**
   * `sort` is a KEY ('newest' | 'price_asc' | 'price_desc' | 'rating' |
   * 'popular'); the server whitelists it and falls back to the default for
   * an unknown value, so a stale bookmark still shows products.
   * `category` is the two-word group the server derives from the name.
   */
  products: (q = '', limit = 40, offset = 0, sort = 'newest', category = '') =>
    /*
     * `/catalog/products.js`, not `/api/shop/products`.
     *
     * Measured 2026-12-08: ArvanCloud bypasses every /api/ response, so
     * the 15 KB catalogue was rebuilt by the origin for every visitor on
     * the busiest page. It caches by FILE EXTENSION — a .txt inside
     * /assets/ is BYPASSed while a .js at a new path is cached.
     *
     * The body is still JSON; only the path's extension changed. It is
     * fetched as text and parsed, never executed.
     */
    cdnRequest<{ total: number; items: ShopProduct[] }>(
      `/catalog/products.js?limit=${limit}&offset=${offset}&sort=${encodeURIComponent(sort)}` +
      (q ? `&q=${encodeURIComponent(q)}` : '') +
      (category ? `&category=${encodeURIComponent(category)}` : ''),
    ),

  /** The category chips. `total` says how many exist; the client shows a
   *  subset and must not imply it is showing all of them. */
  categories: () =>
    request<{ total: number; items: { name: string; count: number }[] }>(
      '/api/shop/categories'),

  product: (id: number | string) =>
    request<ShopProductDetail>(`/api/shop/products/${id}`),

  cart: () => request<Cart>('/api/shop/cart'),

  addToCart: (productId: number, qty = 1) =>
    request<Cart>('/api/shop/cart', {
      method: 'POST',
      body: JSON.stringify({ product_id: productId, qty }),
    }),

  setQty: (itemId: number, qty: number) =>
    request<Cart>(`/api/shop/cart/${itemId}`, {
      method: 'PATCH',
      body: JSON.stringify({ qty }),
    }),

  remove: (itemId: number) =>
    request<Cart>(`/api/shop/cart/${itemId}`, { method: 'DELETE' }),

  checkout: (input: {
    contact_first_name: string
    contact_last_name: string
    contact_phone: string
    postal_code: string
    province: string
    city: string
    address: string
    note?: string
    gateway: GatewayName
    delivery_eta_days: number
  }) =>
    request<{ order_id: number; total_toman: number; gateway: string; redirect_url: string }>(
      '/api/shop/checkout',
      { method: 'POST', body: JSON.stringify(input) },
    ),

  // The product page promises the customer that order status appears in
  // «سفارشهای من». Until these existed that promise led nowhere.
  orders: () => request<{ items: OrderSummary[] }>('/api/shop/orders'),

  order: (id: number | string) =>
    request<OrderDetail>(`/api/shop/orders/${id}`),

  /* The retry the checkout page has always told the customer to make.
     Until this existed, a `pending` order could never be paid at all: shop.py's
     own comment said "no repay route exists", and the customer had to rebuild
     the cart from scratch and hope the gateway worked the second time. */
  repay: (id: number, gateway: string) =>
    request<{ order_id: number; total_toman: number; gateway: string; redirect_url: string }>(
      `/api/shop/orders/${id}/pay`,
      { method: 'POST', body: JSON.stringify({ gateway }) },
    ),
}
