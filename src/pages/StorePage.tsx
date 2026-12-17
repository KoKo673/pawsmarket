import {
  ArrowRight, CalendarPlus, Clock, Globe, MapPin, PawPrint, Phone, Star,
} from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import { useEffect } from 'react'
import { Link, useParams } from 'react-router-dom'

import { Button } from '@/components/ui/button'
import { BOOKING_ENABLED } from '@/lib/booking-rules'
import { bindUtm, readUtm, withUtm } from '@/lib/campaign'
import { faDigits } from '@/lib/fa'
import { localImageSrcSet } from '@/lib/img'
import { storeImagePath } from '@/lib/store-image-fallback'
import { storeLabel } from '@/lib/store-labels'
import type { StoreCategory } from '@/types'

const API = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '')

/** A plain GET. This route is public, so no token and no auth header. */
async function getJson<T>(path: string): Promise<T> {
  const res = await fetch(`${API}${path}`)
  const body = await res.json().catch(() => null)
  if (!res.ok) throw new Error((body as { detail?: string })?.detail || 'درخواست انجام نشد')
  return body as T
}

/**
 * `image_url` in the database is a bare path with no leading slash —
 * `images/stores/real/abc.jpg`. Put straight into `src`, the browser
 * resolves it against the *current page*, so it became
 * `/store/images/stores/…` and 404'd: measured on the deployed page, the
 * box rendered empty with naturalWidth 0. `mediaUrl` does not cover this
 * because it only rewrites paths that start with `/`.
 */
function storeImage(path: string | null): string | undefined {
  if (!path) return undefined
  if (/^https?:\/\//i.test(path)) return path
  return `${API}/${path.replace(/^\//, '')}`
}

/**
 * صفحهٔ عمومی یک مرکز — `/store/:slug`.
 *
 * ── Why this page is the growth channel ──────────────────────────────
 * A clinic has one place it can put a link and be found: its Instagram
 * bio. Until this page existed the product had 27 routes and not one of
 * them was a store — so the only thing a clinic could link to was the
 * map, which shows every competitor around it.
 *
 * The slug is what is linked, not the id: /store/12 says nothing to a
 * customer and breaks the day the row is re-imported. The slug survives
 * a rename of everything except the name itself.
 *
 * ── What it deliberately does not do ─────────────────────────────────
 * No prices, no reviews it cannot verify, no «open now» it cannot be sure
 * of. Opening hours are shown as the clinic typed them. Everything here
 * comes from one row and is the same for every visitor.
 */
interface StoreDetail {
  id: number
  slug: string | null
  name: string
  address: string | null
  category: string | null
  phone: string | null
  description: string | null
  website: string | null
  rating: number | null
  review_count: number | null
  opens_at: string | null
  closes_at: string | null
  image_url: string | null
  categories: string[] | null
  lat: number | null
  lng: number | null
  /** Present only on a `/s/<code>` lookup — the campaign bound to the code. */
  code_utm?: string | null
}

const FA = new Intl.NumberFormat('fa-IR')

/** `09:00:00` → «۹:۰۰» — both sides in Persian digits, not just the hour. */
function faTime(value: string | null): string {
  if (!value) return ''
  const [h, m] = value.split(':')
  return `${FA.format(Number(h))}:${FA.format(Number(m ?? '00')).padStart(2, '۰')}`
}

export function StorePage() {
  /* Two addresses reach this page. `/store/<slug>` is the one a clinic
     puts in its Instagram bio, because the slug says what it is.
     `/s/<code>` is the one that goes in an SMS: a 60-character
     transliterated Persian name in a text message from an unknown number
     reads as a redirect, and the operator said it looked like a scam.
     Both render this page; the only difference is which endpoint resolves
     the store. */
  const { slug, code } = useParams<{ slug?: string; code?: string }>()

  /* The SMS links point here, not at the claim form. Stash the campaign
     tags on arrival, or the hop to /for-business would be the first place
     anyone looked for them and they would already be gone. */
  useEffect(() => { readUtm() }, [slug, code])

  const query = useQuery({
    queryKey: ['store', slug ? 'slug' : 'code', slug ?? code],
    queryFn: () => getJson<StoreDetail>(
      slug
        ? `/api/stores/by-slug/${encodeURIComponent(slug)}`
        : `/api/stores/by-code/${encodeURIComponent(code ?? '')}`),
    enabled: !!(slug || code),
    retry: false,
  })

  /* A short link carries its campaign tag in the row, not the query
     string — a printed or retyped /s/xxxx has no ?utm_source to lose.
     Applied after the response because that is the first moment we know
     which code this was. */
  const boundUtm = query.data?.code_utm
  useEffect(() => {
    if (boundUtm) bindUtm({ utm_source: boundUtm })
  }, [boundUtm])

  // The store's own name, once it is known. Until then App.tsx's table has
  // already set «مرکز خدماتی — پازمارکت», so a slow request leaves a
  // correct-but-generic title rather than the home page's.
  //
  // A link to one specific clinic is exactly what gets pasted into a chat,
  // and the title is what the recipient reads before deciding to click.
  const storeName = query.data?.name
  useEffect(() => {
    if (storeName) document.title = `${storeName} — پازمارکت`
  }, [storeName])

  if (query.isLoading) {
    return (
      <Shell>
        <div className="grid place-items-center py-24" role="status" aria-live="polite">
          <PawPrint className="size-8 animate-pulse text-primary" aria-hidden="true" />
          <span className="sr-only">در حال باز کردن صفحهٔ مرکز…</span>
        </div>
      </Shell>
    )
  }

  if (query.isError || !query.data) {
    return (
      <Shell>
        <div className="glass rounded-3xl p-8 text-center">
          <p className="text-lg font-extrabold">این مرکز پیدا نشد</p>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            ممکن است نشانی عوض شده باشد. از نقشه، مراکز نزدیک خودتان را ببینید.
          </p>
          <Button asChild size="lg" className="mt-5 w-full gap-2">
            <Link to="/explore">
              <ArrowRight className="size-4" aria-hidden="true" />
              دیدن مراکز نزدیک
            </Link>
          </Button>
        </div>
      </Shell>
    )
  }

  const s = query.data
  const hours = s.opens_at && s.closes_at
    ? `${faTime(s.opens_at)} تا ${faTime(s.closes_at)}`
    : null
  const phone = (s.phone ?? '').replace(/[^+\d]/g, '')
  /* Same rule as the list card: a real photo or a dashboard upload is the
     shop's own and is shown as is; no photo — or a stock `generated/…`
     path dealt by an older scheme — falls to the category pool. */
  const heroPath = storeImagePath((s.category ?? 'shop') as StoreCategory, s.id, s.image_url)

  return (
    <Shell>
      <article className="glass overflow-hidden rounded-3xl shadow-lifted">
        {heroPath && (
          <div className="aspect-[16/9] w-full overflow-hidden bg-muted">
            <img src={storeImage(heroPath)} alt=""
                 /* Bundled storefronts have generated webp rungs; photos a
                    clinic uploaded through the dashboard do not, and
                    `localImageSrcSet` returns undefined for them. */
                 srcSet={localImageSrcSet(storeImage(heroPath))}
                 sizes="(min-width: 1280px) 413px, (min-width: 768px) 90vw, 100vw"
                 width={1024}
                 height={768}
                 className="size-full object-cover" loading="eager" />
          </div>
        )}

        <div className="p-6 sm:p-8">
          <div className="flex flex-wrap items-center gap-2">
            {storeLabel(s.category) && (
              <span className="rounded-full bg-primary/10 px-3 py-1 text-xs font-bold text-primary">
                {storeLabel(s.category)}
              </span>
            )}
            {s.rating != null && s.rating > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full bg-accent/10 px-3 py-1 text-xs font-bold text-tide-800">
                <Star className="size-3.5" aria-hidden="true" />
                {FA.format(s.rating)}
                {s.review_count ? (
                  <span className="font-normal text-muted-foreground">
                    ({FA.format(s.review_count)} نظر)
                  </span>
                ) : null}
              </span>
            )}
          </div>

          <h1 className="mt-3 text-2xl font-extrabold leading-tight tracking-tight sm:text-3xl">
            {s.name}
          </h1>

          {s.description && (
            <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
              {s.description}
            </p>
          )}

          {/* ── عملی که زائر آمده انجام دهد ── */}
          <div className="mt-6 grid gap-2.5">
            {phone && (
              <Button asChild size="lg" className="w-full gap-2">
                <a href={`tel:${phone}`}>
                  <Phone className="size-4" aria-hidden="true" />
                  {/* The label is Persian everywhere else on this page, so a
                      Latin-digit number here read as an address bar, not a
                      phone. The `tel:` href keeps Latin digits — that half
                      has to survive being handed to the dialler. */}
                  <span dir="ltr" className="whitespace-nowrap">
                    {faDigits(phone.replace(/^\+98/, '0'))}
                  </span>
                </a>
              </Button>
            )}

            {BOOKING_ENABLED && (
              <Button asChild variant="outline" size="lg" className="w-full gap-2">
                <Link to={`/booking/${s.id}`}>
                  <CalendarPlus className="size-4" aria-hidden="true" />
                  درخواست نوبت
                </Link>
              </Button>
            )}

            {s.website && (
              <Button asChild variant="ghost" size="lg" className="w-full gap-2">
                <a href={s.website} target="_blank" rel="noopener noreferrer nofollow">
                  <Globe className="size-4" aria-hidden="true" />
                  وب‌سایت مرکز
                </a>
              </Button>
            )}
          </div>

          {/* ── جای و ساعت ── */}
          <dl className="mt-6 space-y-3 border-t border-border pt-5 text-sm">
            {s.address && (
              <div className="flex items-start gap-2">
                <dt className="shrink-0 text-muted-foreground">
                  <MapPin className="mt-0.5 size-4" aria-hidden="true" />
                  <span className="sr-only">نشانی</span>
                </dt>
                <dd className="min-w-0 leading-relaxed">{s.address}</dd>
              </div>
            )}

            {hours && (
              <div className="flex items-start gap-2">
                <dt className="shrink-0 text-muted-foreground">
                  <Clock className="mt-0.5 size-4" aria-hidden="true" />
                  <span className="sr-only">ساعت کاری</span>
                </dt>
                <dd className="leading-relaxed">{hours}</dd>
              </div>
            )}

            {/* The raw category codes are not shown: «vet» means nothing to a
                visitor and the label above already says «دامپزشکی». */}
          </dl>

          {s.lat != null && s.lng != null && (
            <Button asChild variant="outline" size="lg" className="mt-5 w-full gap-2">
              <a href={`https://www.openstreetmap.org/?mlat=${s.lat}&mlon=${s.lng}#map=17/${s.lat}/${s.lng}`}
                 target="_blank" rel="noopener noreferrer">
                <MapPin className="size-4" aria-hidden="true" />
                دیدن روی نقشه
              </a>
            </Button>
          )}
        </div>
      </article>

      <div className="mt-6 flex items-start gap-2 px-1 text-xs leading-relaxed text-muted-foreground">
        <PawPrint className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden="true" />
        {/* ── Why this is a <span> and not bare text ───────────────────
            This was a `<p className="flex">` with the sentence as raw text
            nodes. Every text node and every <Link> became its own flex
            item, and flex lays items out in a row: the sentence broke into
            four columns and read as garbled fragments instead of flowing
            prose. One <span> makes the whole sentence a single item that
            wraps normally, with the paw floating beside it. */}
        <span>
        {/* ── What this used to say, and why it was wrong ──────────────
            It said «اطلاعات این صفحه را خود مرکز در پازمارکت ثبت کرده است» —
            that the centre entered this itself. It did not. The phone,
            hours, photo and rating came from a Google Maps enrichment file
            imported by migration 0020, and the rating beside it is Google's.

            Saying a business supplied information it has never seen is the
            site making a false statement about a real business to its own
            customers. It was also self-contradicting: the sentence invited
            a correction through support, which only makes sense if the
            centre can change the page — and until it claims the listing,
            it cannot.

            What is true: the page is compiled from public sources, and the
            centre can take it over and correct it. Both halves are useful
            to a reader, and the second is the reason to call a clinic at
            all. */}
        این صفحه از اطلاعات عمومی گردآوری شده است و ممکن است کامل نباشد. اگر
        مرکز شماست،{' '}
        {/* The campaign tags arrive on the store link and must survive this
            hop. readUtm() has already stashed them in sessionStorage, but
            carrying them in the URL too keeps the address shareable and
            makes what happened visible while testing a campaign. */}
        <Link to={withUtm(`/for-business?store=${s.id}`)}
              className="font-bold text-primary hover:underline">
          درخواست دسترسی
        </Link>
        {' '}بدهید تا خودتان اصلاحش کنید؛ اگر چیز نادرستی دیدید، از{' '}
        <Link to="/support" className="font-bold text-primary hover:underline">
          پشتیبانی
        </Link>
        {' '}بگویید.
        </span>
      </div>
    </Shell>
  )
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="mx-auto w-full max-w-2xl px-4 pb-20 pt-24 sm:px-6">
      {children}
    </div>
  )
}
