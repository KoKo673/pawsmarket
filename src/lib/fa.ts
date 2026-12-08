/**
 * Persian (Farsi) formatting helpers.
 *
 * Iranian UIs render user-facing numbers with Eastern-Arabic digits
 * (۰۱۲۳۴۵۶۷۸۹), the ٫ decimal separator and ٬ group separator.
 * Keep technical fields (input[type=number], tel: hrefs, lat/lng) in
 * Latin digits and convert only at the presentation layer.
 */

const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹'

/** Convert every Latin digit in a string/number to its Persian glyph. */
export function faDigits(value: string | number): string {
  return String(value).replace(/\d/g, (d) => FA_DIGITS[Number(d)])
}

/** Group-separated Persian number: 25000000 → «۲۵٬۰۰۰٬۰۰۰» */
export function faNum(value: number): string {
  return new Intl.NumberFormat('fa-IR').format(value)
}

/** Persian decimal (rating etc.): 4.8 → «۴٫۸» */
export function faDecimal(value: number, digits = 1): string {
  return faDigits(value.toFixed(digits)).replace('.', '٫')
}

/** Price in Iranian Toman. `0` is shown as free/adoption. */
export function faPrice(value: number, freeLabel = 'رایگان'): string {
  if (value === 0) return freeLabel
  return `${faNum(value)} تومان`
}

/**
 * «۰۹:۰۰ تا ۲۱:۰۰» — opening hours the way Iranian shopfronts write them.
 * 24h input (`opensAt`/`closesAt`), Persian digits, `تا` instead of a hyphen.
 * A 00:00–23:59/24:00 span means the place never closes and is reported as
 * «شبانه‌روزی» rather than the literal «۰۰:۰۰ تا ۲۴:۰۰», which reads as a bug.
 */
export function faTimeRange(from?: string, to?: string): string {
  if (!from || !to) return 'ساعات ثبت نشده'
  const wrapsMidnight = (t: string) => t === '00:00' || t === '24:00'
  if (wrapsMidnight(from) && (wrapsMidnight(to) || to === '23:59')) return 'شبانه‌روزی'
  return `${faDigits(from)} تا ${faDigits(to)}`
}

/** Phone numbers keep their separators but show Persian digits: 021-88105091 → «۰۲۱-۸۸۱۰۵۰۹۱» */
export function faPhone(phone: string): string {
  return faDigits(phone.trim())
}

/**
 * Compact price for tight spaces (map pins, chips):
 * 2150000 → «۲٫۲م» · 420000 → «۴۲۰ه» (میلیون / هزار)
 * Millions keep one decimal below 10M so 2.15M never rounds to «۲م».
 */
export function faPriceShort(value: number): string {
  if (value === 0) return 'رایگان'
  if (value >= 1_000_000) {
    // Round via integer 100k steps — avoids float quirks (2.15M → «۲٫۲م»)
    const m = Math.round(value / 100_000) / 10
    return m < 10 ? `${faDigits(m.toFixed(1)).replace('.', '٫')}م` : `${faDigits(Math.round(m))}م`
  }
  if (value >= 1_000) return `${faDigits(Math.round(value / 1_000))}ه`
  return faDigits(value)
}

/**
 * تاریخ شمسی — یک تعریف، نه دوازده.
 *
 * Measured 2026-11-23: `new Intl.DateTimeFormat('fa-IR', ...)` appeared in
 * twelve files, each with its own style. Two of them already disagreed
 * about whether to include the time, so the same order showed a different
 * date on the list and on its own page.
 *
 * `fa-IR` on a Persian locale gives the Jalali calendar for free — this
 * wrapper exists for the consistency, not for the digits.
 */
const DATE_ONLY = new Intl.DateTimeFormat('fa-IR', { dateStyle: 'medium' })
const DATE_TIME = new Intl.DateTimeFormat('fa-IR', {
  dateStyle: 'medium', timeStyle: 'short',
})

/**
 * اجزای تاریخ شمسی: [سال, ماه, روز] به عدد لاتین.
 *
 * `faDate` یک رشتهٔ آماده می‌دهد — برای نمایش خوب است، ولی تقویم به عدد
 * نیاز دارد تا خانه‌ها را بچیند. `Intl` با تقویم `persian` همین را
 * می‌دهد بدون هیچ کتابخانهٔ اضافه.
 *
 * Measured: `new Date('2026-12-08')` is UTC midnight; reading it with
 * `formatToParts` in the local zone would show the previous day west of
 * Greenwich. The parts are read in `UTC` on purpose, because the API's
 * `day` column is a date, not an instant.
 */
const PERSIAN_PARTS = new Intl.DateTimeFormat('en-US-u-ca-persian', {
  year: 'numeric', month: 'numeric', day: 'numeric', timeZone: 'UTC',
})

export function toJalali(iso: string): [number, number, number] {
  const d = new Date(`${iso}T00:00:00Z`)
  if (Number.isNaN(d.getTime())) return [0, 0, 0]
  const parts = PERSIAN_PARTS.formatToParts(d)
  const num = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0)
  return [num('year'), num('month'), num('day')]
}

export function faDate(iso: string, withTime = false): string {
  const d = new Date(iso)
  // An unparseable timestamp must not render "Invalid Date" in Persian.
  if (Number.isNaN(d.getTime())) return '—'
  return (withTime ? DATE_TIME : DATE_ONLY).format(d)
}

/**
 * A URL that is safe to put in an `href`, or undefined.
 *
 * Scraped values reach an anchor in the admin sourcing page: `supplier_url`
 * comes from Torob, so it is attacker-influenceable input rendered on a
 * page an operator opens while logged in. React does not sanitise an href
 * scheme — `<a href="javascript:...">` runs on click — so the check is here.
 *
 * The backend rejects non-http(s) on write (`catalog_sync._http_url`), but
 * rows written before that guard are still in the database, so the render
 * path keeps its own check. Defence in depth, not duplication: one stops
 * new bad rows, the other stops existing ones from executing.
 */
export function safeHref(url?: string | null): string | undefined {
  if (!url) return undefined
  const s = url.trim()
  // Control characters are how ` javascript:` and `java\tscript:` get past
  // a naive startsWith — the browser strips them before parsing the scheme.
  if (/[\u0000-\u001f]/.test(s.slice(0, 12))) return undefined
  return /^https?:\/\//i.test(s) ? s : undefined
}
