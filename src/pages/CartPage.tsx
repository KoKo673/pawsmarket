import { CreditCard, Loader2, Minus, Plus, ShoppingCart, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { digitsOnly, normalisePhone, toPersianDigits } from '@/components/auth/phone'
import { faDigits, faPrice } from '@/lib/fa'
import { trackBeginCheckout } from '@/lib/gtag'
import { GATEWAYS, shopApi, type GatewayName } from '@/lib/shop-api'
import { useAuthStore } from '@/store/auth.store'

/**
 * سبد خرید و پرداخت.
 *
 * The gateway is chosen here rather than in the backend because it is the
 * customer's choice, not a policy: Zibal and ZarinPal differ in what they
 * accept and who pays the fee, and both are wired.
 *
 * The price the customer sees is what the server will charge — checkout
 * re-reads every product and refuses with 409 if it moved. So a total
 * that differs from what this page showed is a real event, not a glitch,
 * and its message is surfaced rather than swallowed.
 */
/**
 * سی و یک استان ایران. یک فهرست بسته، چون این تنها جایی است که لازم است.
 *
 * پیش از این هیچ فیلد استانی نبود و اپراتور باید استان را از دل پاراگراف
 * آزاد آدرس حدس می‌زد. فهرست استان‌ها ثابت است، پس یک `<select>` است نه
 * یک فیلد متن — یک انتخاب از فهرست را نمی‌شود غلط تایپ کرد.
 *
 * شهر عمداً در این فهرست نیست: فهرست کاملی از شهرهای ایران در این پروژه
 * وجود ندارد و یک فهرست ناقص مشتری را مجبور می‌کند نزدیک‌ترین شهر غلط را
 * انتخاب کند.
 */
const PROVINCES = [
  'آذربایجان شرقی', 'آذربایجان غربی', 'اردبیل', 'اصفهان', 'البرز',
  'ایلام', 'بوشهر', 'تهران', 'چهارمحال و بختیاری', 'خراسان جنوبی',
  'خراسان رضوی', 'خراسان شمالی', 'خوزستان', 'زنجان', 'سمنان',
  'سیستان و بلوچستان', 'فارس', 'قزوین', 'قم', 'کردستان', 'کرمان',
  'کرمانشاه', 'کهگیلویه و بویراحمد', 'گلستان', 'گیلان', 'لرستان',
  'مازندران', 'مرکزی', 'هرمزگان', 'همدان', 'یزد',
]

export function CartPage() {
  const queryClient = useQueryClient()
  const user = useAuthStore((s) => s.user)

  const cart = useQuery({
    queryKey: ['cart'],
    queryFn: shopApi.cart,
    enabled: !!user,
  })

  // ── نام و نام خانوادگی جدا ────────────────────────────────────────
  // This used to be ONE field («نام و نام خانوادگی»). A shipping label
  // prints the two separately, and an operator reading «علی رضایی» in a
  // single box has to guess which half is which — measured 2026-12-05,
  // when the owner could not address a real parcel from the order row.
  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')
  const [phone, setPhone] = useState('')
  // ── اطلاعاتی که باربری می‌خواهد ────────────────────────────────────
  // None of these existed. `address` alone is free text and a postal code
  // cannot be parsed out of it without guessing — and a wrong guess sends
  // the parcel to the wrong city.
  const [postalCode, setPostalCode] = useState('')
  const [province, setProvince] = useState('')
  const [city, setCity] = useState('')
  const [address, setAddress] = useState('')
  const [note, setNote] = useState('')
  // Bale by default: it is the gateway the first real purchase went
  // through, and Zibal in production is still its public test account —
  // `settle_payment` refuses those as sandbox, so a customer who picks it
  // pays and gets an order that never leaves `pending`.
  const [gateway, setGateway] = useState<GatewayName>('bale')
  const [deliveryDays, setDeliveryDays] = useState(3)
  const [error, setError] = useState<string | null>(null)
  // Bale's invoice link, shown instead of a redirect — see onSuccess.
  const [baleInvoice, setBaleInvoice] = useState<string | null>(null)
  const [baleOrderId, setBaleOrderId] = useState<number | null>(null)

  // Prefill from the account so a signed-in customer does not retype their
  // own name on a phone. `display_name` is a single string, so it is split
  // on the first space: everything before it is the first name and
  // everything after it is the rest. A one-word name fills the first field
  // and leaves the last empty, which the customer then completes — better
  // than putting the whole thing in «نام» and leaving «نام خانوادگی» blank
  // while the form says it is ready.
  useEffect(() => {
    if (!user) return
    const whole = (user.display_name || user.username || '').trim()
    if (!whole) return
    const cut = whole.indexOf(' ')
    setFirstName((v) => v || (cut === -1 ? whole : whole.slice(0, cut)))
    setLastName((v) => v || (cut === -1 ? '' : whole.slice(cut + 1).trim()))
  }, [user])

  // A failed quantity change or removal used to do nothing at all: the
  // click had no effect and no message. On a dead network that reads as a
  // broken page rather than as a request that failed.
  const itemsError = (err: unknown) =>
    setError(err instanceof Error ? err.message : 'تغییر سبد انجام نشد')

  const setQty = useMutation({
    mutationFn: ({ id, qty }: { id: number; qty: number }) => shopApi.setQty(id, qty),
    onSuccess: (data) => queryClient.setQueryData(['cart'], data),
    onError: itemsError,
  })

  const remove = useMutation({
    mutationFn: (id: number) => shopApi.remove(id),
    onSuccess: (data) => queryClient.setQueryData(['cart'], data),
    onError: itemsError,
  })

  const checkout = useMutation({
    mutationFn: () => shopApi.checkout({
      contact_first_name: firstName.trim(),
      contact_last_name: lastName.trim(),
      contact_phone: normalisePhone(phone),
      postal_code: postalCode.trim(),
      province: province.trim(),
      city: city.trim(),
      address: address.trim(),
      note: note.trim() || undefined,
      gateway,
      delivery_eta_days: deliveryDays,
    }),
    onSuccess: (res) => {
      // `begin_checkout` fires here and not on the button press: the cart
      // the customer is paying for is the one the server just priced and
      // accepted, not the one this component held a moment earlier. If the
      // order was refused (409 on a moved price) there is no checkout to
      // begin, and the funnel would be counting one that never started.
      if (cart.data) trackBeginCheckout(cart.data)

      // ── Bale never sends the browser back ─────────────────────────
      // Zibal and ZarinPal return the buyer to /order/result themselves,
      // so navigating away IS the handoff. Bale does not: the invoice
      // opens in Bale's web client, the money is taken inside the
      // messenger, and the confirmation reaches the server by webhook.
      // There is no return URL and no result page to land on.
      //
      // So Bale does NOT navigate here. The customer gets the link and
      // keeps this tab, where the notice explains where the order will
      // show up. Navigating straight to the invoice would work too, but
      // then the tab is gone and the sentence explaining what happens
      // next would never be read — while the order sits at `pending`
      // until a webhook this customer cannot see settles it.
      if (res.gateway === 'bale') {
        setError(null)
        setBaleInvoice(res.redirect_url)
        setBaleOrderId(res.order_id)
        return
      }
      window.location.href = res.redirect_url
    },
    onError: (err: unknown) => {
      const message = err instanceof Error ? err.message : 'ثبت سفارش انجام نشد'
      setError(message)
      // A 409 means the server saw a different price than this page holds.
      // Without refetching, the customer keeps looking at the stale total
      // and every retry earns the same 409 — measured. Refreshing the cart
      // is what turns the error into something they can act on.
      if (message.includes('قیمت') || message.includes('موجود نیست')) {
        void queryClient.invalidateQueries({ queryKey: ['cart'] })
      }
    },
  })

  if (!user) {
    return (
      <Shell>
        <div className="rounded-3xl border border-border bg-muted/30 px-6 py-16 text-center">
          <ShoppingCart className="mx-auto size-8 text-muted-foreground" />
          <p className="mt-3 text-sm font-semibold">برای دیدن سبد خرید وارد شوید</p>
          <Button asChild className="mt-4">
            <Link to="/login?next=/cart">ورود</Link>
          </Button>
        </div>
      </Shell>
    )
  }

  if (cart.isPending) {
    return <Shell><div className="grid place-items-center py-24"><Loader2 className="size-6 animate-spin text-muted-foreground" /></div></Shell>
  }

  const items = cart.data?.items ?? []
  const total = cart.data?.total_toman ?? 0

  if (items.length === 0) {
    return (
      <Shell>
        <div className="rounded-3xl border border-border bg-muted/30 px-6 py-16 text-center">
          <ShoppingCart className="mx-auto size-8 text-muted-foreground" />
          <p className="mt-3 text-sm font-semibold">سبد خرید خالی است</p>
          <Button asChild variant="outline" className="mt-4">
            <Link to="/shop">رفتن به فروشگاه</Link>
          </Button>
        </div>
      </Shell>
    )
  }

  // Mirrors `CheckoutIn` exactly. A client rule that is looser than the
  // server's means the customer taps «پرداخت» and gets a 422 naming a
  // field; a client rule that is stricter means a valid order is refused
  // here with no explanation. Both are measured failures in this file's
  // history, so the two lists are kept side by side on purpose.
  const invalid = firstName.trim().length < 2
    || lastName.trim().length < 2
    || digitsOnly(phone).length < 8
    || digitsOnly(postalCode).length !== 10
    || !province.trim()
    || city.trim().length < 2
    || address.trim().length < 10

  return (
    <Shell>
      <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
        {/* ── items ───────────────────────────────────────────── */}
        <section aria-label="اقلام سبد">
          <ul className="space-y-3">
            {items.map((it) => (
              <li key={it.id}
                  className="flex gap-3 rounded-2xl border border-border bg-card p-3">
                <div className="min-w-0 flex-1">
                  <p className="line-clamp-2 text-sm font-bold">{it.name}</p>
                  <p className="mt-1 text-sm font-extrabold text-primary">
                    {faPrice(it.unit_price)}
                  </p>
                  {it.price_changed && (
                    <p className="mt-1 text-[11px] font-semibold text-destructive-text">
                      قیمت از {faPrice(it.price_when_added)} تغییر کرده است
                    </p>
                  )}
                </div>

                <div className="flex flex-col items-end gap-2">
                  <div className="flex items-center gap-1 rounded-xl border border-border">
                    <Button
                      type="button" size="icon" variant="ghost" className="size-11"
                      aria-label="کم کردن"
                      disabled={it.qty <= 1 || setQty.isPending}
                      onClick={() => setQty.mutate({ id: it.id, qty: it.qty - 1 })}
                    >
                      <Minus className="size-3.5" />
                    </Button>
                    <span className="min-w-6 text-center text-sm font-bold">{faDigits(it.qty)}</span>
                    <Button
                      type="button" size="icon" variant="ghost" className="size-11"
                      aria-label="زیاد کردن"
                      disabled={it.qty >= 20 || setQty.isPending}
                      onClick={() => setQty.mutate({ id: it.id, qty: it.qty + 1 })}
                    >
                      <Plus className="size-3.5" />
                    </Button>
                  </div>
                  <button
                    type="button"
                    onClick={() => remove.mutate(it.id)}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-muted-foreground hover:text-destructive-text"
                  >
                    <Trash2 className="size-3" />
                    حذف
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </section>

        {/* ── checkout ────────────────────────────────────────── */}
        <aside className="space-y-4">
          <div className="rounded-2xl border border-border bg-card p-4">
            <div className="flex items-baseline justify-between">
              <span className="text-sm font-semibold text-muted-foreground">جمع</span>
              <span className="text-xl font-extrabold text-primary">{faPrice(total)}</span>
            </div>
          </div>

          <form
            className="space-y-3 rounded-2xl border border-border bg-card p-4"
            onSubmit={(e) => {
              e.preventDefault()
              setError(null)
              if (!invalid) checkout.mutate()
            }}
          >
            {/* ── گیرنده ────────────────────────────────────────────────
                Two fields, not one. A carrier's label prints the family
                name on its own line, and an operator who gets «علی رضایی»
                in one box has to guess where the split is. */}
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="c-first">نام</Label>
                <Input id="c-first" value={firstName}
                       onChange={(e) => setFirstName(e.target.value)}
                       autoComplete="given-name" required />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="c-last">نام خانوادگی</Label>
                <Input id="c-last" value={lastName}
                       onChange={(e) => setLastName(e.target.value)}
                       autoComplete="family-name" required />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="c-phone">شماره تماس</Label>
              {/* Persian digits shown, Latin sent. `dir="ltr"` because a
                  phone number reads left-to-right; the DISPLAYED digits are
                  Persian because that is what the rest of the page is and
                  what a Persian keyboard produces. Both were inconsistent
                  before: the field showed Latin and silently discarded
                  Persian input. */}
              <Input id="c-phone" value={toPersianDigits(phone)}
                     onChange={(e) => setPhone(digitsOnly(e.target.value).slice(0, 11))}
                     inputMode="numeric" dir="ltr" autoComplete="tel"
                     placeholder="۰۹۱۲۳۴۵۶۷۸۹" required />
            </div>

            {/* ── استان و شهر ───────────────────────────────────────────
                A `<select>` for the province because the list is closed and
                known; a text field for the city because a complete list of
                Iranian cities is not something this project has, and a
                partial list forces the customer to pick the nearest WRONG
                city — worse than typing the right one. */}
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="c-province">استان</Label>
                <select
                  id="c-province" value={province} required
                  onChange={(e) => setProvince(e.target.value)}
                  className="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm"
                >
                  <option value="">انتخاب کنید…</option>
                  {PROVINCES.map((p) => <option key={p} value={p}>{p}</option>)}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="c-city">شهر</Label>
                <Input id="c-city" value={city}
                       onChange={(e) => setCity(e.target.value)}
                       autoComplete="address-level2" required />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="c-postal">کد پستی</Label>
              {/* ۱۰ رقم، و همان قاعدهٔ ارقام فارسی. بدون این، باربری بسته
                  را قبول نمی‌کند و سفارش برمی‌گردد. */}
              <Input id="c-postal" value={toPersianDigits(postalCode)}
                     onChange={(e) => setPostalCode(digitsOnly(e.target.value).slice(0, 10))}
                     inputMode="numeric" dir="ltr" autoComplete="postal-code"
                     placeholder="۱۰ رقم" required />
              {postalCode && digitsOnly(postalCode).length !== 10 && (
                <p className="text-[11px] text-muted-foreground">
                  کد پستی باید ۱۰ رقم باشد.
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="c-addr">نشانی کامل</Label>
              <textarea
                id="c-addr" value={address} onChange={(e) => setAddress(e.target.value)}
                rows={3} required
                autoComplete="street-address"
                placeholder="خیابان، کوچه، پلاک، واحد"
                className="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="c-note">یادداشت (اختیاری)</Label>
              <Input id="c-note" value={note} onChange={(e) => setNote(e.target.value)} />
            </div>

            <fieldset className="space-y-2 pt-2">
              <legend className="text-sm font-bold">زمان تحویل</legend>
              <p className="text-xs text-muted-foreground">
                حداقل ۲ تا ۳ روز کاری پس از ثبت سفارش
              </p>
              <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="روز تحویل">
                {[2, 3, 4, 5, 7].map((d) => (
                  // The input is sr-only, so the global :focus-visible ring
                  // lands on a 1×1 clipped box: a keyboard user tabbing
                  // through this group saw no focus at all. `has-[:focus-visible]`
                  // puts the ring on the label the eye is looking at, and
                  // selection carries a checkmark as well as colour.
                  <label key={d}
                         className={`flex cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-2 text-sm font-semibold has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-primary has-[:focus-visible]:ring-offset-2 has-[:focus-visible]:ring-offset-background ${deliveryDays === d ? 'border-primary bg-primary/10 text-primary' : 'border-border'}`}>
                    <span aria-hidden className={deliveryDays === d ? 'opacity-100' : 'opacity-0'}>✓</span>
                    <input type="radio" name="delivery-days" value={d}
                           checked={deliveryDays === d}
                           onChange={() => setDeliveryDays(d)}
                           className="sr-only" />
                    {faDigits(d)} روز کاری
                  </label>
                ))}
              </div>
            </fieldset>

            <fieldset className="space-y-2 pt-2">
              <legend className="text-sm font-bold">درگاه پرداخت</legend>
              {GATEWAYS.map(({ value, label }) => (
                <label key={value}
                       className="flex cursor-pointer items-center gap-2 rounded-xl border border-border px-3 py-2 text-sm">
                  <input
                    type="radio" name="gateway" value={value}
                    checked={gateway === value}
                    onChange={() => setGateway(value)}
                  />
                  {label}
                </label>
              ))}
            </fieldset>

            {error && (
              <p role="alert" className="rounded-xl bg-destructive/10 px-3 py-2 text-xs font-semibold text-destructive-text">
                {error}
              </p>
            )}

            {/* Bale: no browser return, so this replaces the redirect.
                The order is saved and `pending`; the link is the only way
                to pay it, and it is re-openable — the invoice is not
                single-use until it is actually paid. */}
            {baleInvoice && (
              <div role="status"
                   className="space-y-2 rounded-xl bg-primary/10 px-3 py-3 text-xs">
                <p className="font-semibold">
                  سفارش ثبت شد (شمارهٔ {faDigits(baleOrderId ?? 0)}).
                </p>
                {/* ── The invoice arrives IN the chat, not on a page ──
                    Bale has no web invoice page, so the button opens the
                    bot and the invoice is sent there. Saying «فاکتور در
                    بله باز می‌شود» made a customer expect a page and look
                    for one; the button now says what actually happens. */}
                <p>
                  روی دکمه بزنید تا گفتگوی بازو در بله باز شود. فاکتور همان‌جا
                  برایتان فرستاده می‌شود؛ کافی است دکمهٔ «پرداخت» را بزنید.
                </p>
                <p>
                  بعد از پرداخت، وضعیت سفارش در «سفارش‌های من» به
                  «پرداخت‌شده» تغییر می‌کند. ممکن است چند لحظه طول بکشد؛
                  لازم نیست صفحه را ببندید.
                </p>
                <a href={baleInvoice} target="_blank" rel="noreferrer"
                   className="inline-block rounded-lg border border-border bg-card px-3 py-2 font-semibold">
                  باز کردن بازوی پازمارکت در بله
                </a>
              </div>
            )}

            {/* ── Once the invoice exists this button must stop working ──
                The first version left it enabled. A second click re-runs
                checkout, which creates a SECOND order with its own invoice,
                and the customer pays twice — exactly the duplicate charge
                the backend labels and refunds but should never see. The cart
                is already emptied server-side, so the honest thing to show
                is the invoice that exists, not another chance to pay. */}
            {baleInvoice ? (
              <p className="rounded-xl bg-muted px-3 py-2 text-center text-xs font-semibold text-muted-foreground">
                سفارش ثبت شده است. برای پرداخت، فاکتور بالا را باز کنید.
              </p>
            ) : (
              <Button type="submit" size="lg" className="w-full gap-2"
                      disabled={invalid || checkout.isPending}>
                {checkout.isPending
                  ? <Loader2 className="size-4 animate-spin" />
                  : <CreditCard className="size-4" />}
                پرداخت و ثبت سفارش
              </Button>
            )}

            <p className="text-center text-[11px] leading-relaxed text-muted-foreground">
              پرداخت در صفحهٔ درگاه انجام می‌شود. سفارش فقط پس از تأیید
              سرور ثبت می‌شود.
            </p>
          </form>
        </aside>
      </div>
    </Shell>
  )
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="mx-auto max-w-4xl px-4 pb-24 pt-28 sm:px-6">
      <h1 className="mb-6 text-2xl font-extrabold tracking-tight">سبد خرید</h1>
      {children}
    </div>
  )
}
