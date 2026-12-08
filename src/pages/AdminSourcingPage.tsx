import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertCircle, Bell, Check, Loader2, Package, Truck } from 'lucide-react'
import { useState } from 'react'

import { AdminNav } from '@/components/AdminNav'
import { Button } from '@/components/ui/button'
import { faDigits, safeHref } from '@/lib/fa'
import { adminApi, type OrderLine, type SourcingRow } from '@/lib/admin-api'

/**
 * صف تأمین — سفارش‌هایی که پولشان رسیده و باید کالا از جایی خریداری شود.
 *
 * ── چرا این صفحه هست ────────────────────────────────────────────────
 * اندازه‌گیری ۲۰۲۶-۱۱-۲۳ روی production:
 *
 *     orders ever 0
 *     هر مسیری از پرداخت به فروشنده   هیچ
 *
 * یعنی وقتی پرداخت تأیید می‌شد، `orders.status` می‌شد `paid` و **تمام**.
 * پنل ادمین فیلتر `sourcing` را از روز اول داشت و هیچ کدی هرگز آن را
 * نمی‌نوشت. یک سفارش پرداخت‌شده فقط یک ردیف بود که خوانده می‌شد و
 * مشتری باید پول می‌داد و منتظر می‌ماند.
 *
 * ── چرا مرورگر سفارش خودکار نمی‌دهد ──────────────────────────────
 * PawsMarket aggregator است؛ کالا مال خودش نیست و فروشنده هر ردیف یک
 * سایت شخص ثالث است. سفارش خودکار یعنی دادن آدرس مشتری به یک شخص ثالثِ
 * نامشخص و پرداخت به کسی که API عمومی سفارش ندارد. پایین صفحه همیشه
 * یک انسان است. پس این صفحه **گم‌نشدن** را تضمین می‌کند، نه خودکارسازی
 * را: هر سفارش یک لینک خرید مستقیم دارد و یک دکمهٔ «مرحلهٔ بعد».
 *
 * ── ترتیب ────────────────────────────────────────────────────────
 * قدیمی‌ترین اول. سفارشی که بیشتر صبر کرده، بیشتر احتمال دارد فراموش
 * شود، و فهرستی که از تازه به قدیم مرتب باشد دقیقاً همان را پنهان می‌کند.
 */

const STATUS_FA: Record<string, string> = {
  paid: 'پرداخت‌شده — منتظر تأمین',
  sourcing: 'در حال تأمین',
  shipped: 'ارسال‌شده — منتظر تحویل',
}

/** مرحلهٔ بعدی، و برچسبش. `null` یعنی اینجا آخر خط است. */
function nextStep(status: string): { to: string; label: string } | null {
  if (status === 'paid') return { to: 'sourcing', label: 'شروع تأمین' }
  if (status === 'sourcing') return { to: 'shipped', label: 'ارسال شد' }
  // The step that was missing. `ALLOWED` in app/sourcing.py has always
  // permitted `shipped → delivered`, and nothing in the admin UI could
  // reach it: an order reached «ارسال شد» and stayed there forever, so a
  // customer who received the parcel saw «ارسال‌شده» for the rest of
  // time. The queue also has to keep listing a shipped order, or it falls
  // out of sight the moment it leaves the warehouse.
  if (status === 'shipped') return { to: 'delivered', label: 'تحویل شد' }
  return null
}

/** «۳۰ ساعت» را «۱ روز و ۶ ساعت» می‌کند — برای تصمیم، نه برای دقت. */
function waiting(hours: number | null): string {
  if (hours === null || Number.isNaN(hours)) return '—'
  const h = Math.max(0, Math.round(hours))
  if (h < 24) return `${faDigits(h)} ساعت`
  const d = Math.floor(h / 24)
  const rest = h % 24
  return rest === 0 ? `${faDigits(d)} روز` : `${faDigits(d)} روز و ${faDigits(rest)} ساعت`
}

/** یک روز کاری یعنی ۲۴ ساعت؛ بیشتر از آن رنگ هشدار می‌گیرد. */
const LATE_HOURS = 24

function Row({ row }: { row: SourcingRow }) {
  const qc = useQueryClient()
  const [opened, setOpened] = useState(false)
  // The ship form. Kept closed until «ارسال شد» is pressed, because a
  // carrier field sitting on every row invites someone to fill it for an
  // order that has not shipped yet.
  const [shipping, setShipping] = useState(false)
  const [code, setCode] = useState('')
  const [carrier, setCarrier] = useState('')

  const detail = useQuery({
    queryKey: ['admin-order', row.id],
    queryFn: () => adminApi.order(row.id),
    enabled: opened,
  })

  const advance = useMutation({
    mutationFn: (vars: { to: string; code?: string; carrier?: string }) =>
      adminApi.setOrderStatus(
        row.id, vars.to,
        vars.code ? { code: vars.code, carrier: vars.carrier } : undefined),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin-sourcing'] })
      qc.invalidateQueries({ queryKey: ['admin-order', row.id] })
      setShipping(false)
      setCode('')
      setCarrier('')
    },
  })

  const renudge = useMutation({
    mutationFn: () => adminApi.notifyOrder(row.id),
  })

  const late = (row.hours_since_paid ?? 0) > LATE_HOURS
  const step = nextStep(row.status)

  return (
    <li className={`rounded-2xl border bg-card p-4 ${
      late ? 'border-destructive/50' : 'border-border'}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm font-bold">سفارش #{faDigits(row.id)}</p>
            <span className="rounded-md bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground">
              {STATUS_FA[row.status] ?? row.status}
            </span>
            {late && (
              <span className="flex items-center gap-1 text-[11px] font-bold text-destructive">
                <AlertCircle className="size-3" aria-hidden />
                {waiting(row.hours_since_paid)} منتظر
              </span>
            )}
            {/* چند قلم خریداری شده — تصمیم «آماده ارسال؟» با یک نگاه. */}
            {row.lines_total > 0 && (
              <span className={`rounded-md px-1.5 py-0.5 text-[11px] font-bold ${
                row.lines_bought === row.lines_total
                  ? 'bg-green-500/10 text-green-700 dark:text-green-400'
                  : 'bg-amber-500/10 text-amber-700 dark:text-amber-400'}`}>
                {faDigits(row.lines_bought)}/{faDigits(row.lines_total)} خریداری‌شده
              </span>
            )}
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            {row.contact_name} · {faDigits(row.contact_phone)}
          </p>
          {/* ── آنچه باربری می‌خواهد ──────────────────────────────────
              Before 2026-12-05 this row had one free-text address and no
              postal code, so the operator had to guess the province and
              could not fill in a waybill at all. Each piece is its own
              line now, and a missing postal code says so instead of
              leaving a gap that looks like a blank field. */}
          {(row.province || row.city) && (
            <p className="mt-0.5 text-xs text-muted-foreground">
              {[row.province, row.city].filter(Boolean).join('، ')}
            </p>
          )}
          {row.postal_code ? (
            // Latin digits on purpose. `faDigits` would render «۱۲۳۴۵»
            // inside an `ltr` box, and the operator pastes this into a
            // carrier's form — which accepts 0-9, not ۰-۹. A code that
            // must be retyped is a code that gets mistyped.
            <p className="mt-0.5 text-xs text-muted-foreground" dir="ltr">
              <span className="select-all font-mono">{row.postal_code}</span>
            </p>
          ) : (
            <p className="mt-0.5 text-xs font-semibold text-destructive">
              کد پستی ثبت نشده — پیش از ارسال از مشتری بگیرید
            </p>
          )}
          <p className="mt-0.5 truncate text-xs text-muted-foreground">{row.address}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={() => setOpened((v) => !v)}
          >
            <Package className="size-3.5" aria-hidden />
            {opened ? 'بستن اقلام' : 'اقلام و لینک خرید'}
          </Button>

          {step && (
            <Button
              size="sm"
              disabled={advance.isPending}
              /* «ارسال شد» opens the form instead of firing: the tracking
                 code is the whole point of the shipped state, and a
                 one-click ship without it leaves the customer with a word.
                 Every other step has nothing extra to ask. */
              onClick={() =>
                step.to === 'shipped'
                  ? setShipping((v) => !v)
                  : advance.mutate({ to: step.to })}
            >
              {advance.isPending
                ? <Loader2 className="size-3.5 animate-spin" aria-hidden />
                : <Truck className="size-3.5" aria-hidden />}
              {step.label}
            </Button>
          )}

          {/* The automatic notice already ran at the payment callback. This
              is the retry for the case where Bale was down at that moment —
              the order is already paid, so nothing else would resend it. */}
          <Button
            size="sm"
            variant="ghost"
            disabled={renudge.isPending}
            onClick={() => renudge.mutate()}
            title="فرستادن دوبارهٔ اعلان تأمین به بله"
          >
            <Bell className="size-3.5" aria-hidden />
          </Button>
        </div>
      </div>

      {/* The ship form. Its own row so it reads as a decision, not as more
          buttons. Enter submits; the code field is focused on open because
          that is the only thing anyone types here. */}
      {shipping && (
        <form
          className="mt-3 flex flex-wrap items-end gap-2 border-t border-border pt-3"
          onSubmit={(e) => {
            e.preventDefault()
            if (!code.trim()) return
            advance.mutate({ to: 'shipped', code: code.trim(), carrier: carrier.trim() })
          }}
        >
          <label className="flex-1 text-[11px] font-semibold text-muted-foreground">
            کد رهگیری
            <input
              autoFocus
              value={code}
              onChange={(e) => setCode(e.target.value)}
              dir="ltr"
              inputMode="numeric"
              placeholder="مثلاً 24301999888777665544"
              className="mt-1 block w-full rounded-lg border border-border bg-background px-2 py-1.5 font-mono text-sm text-foreground"
            />
          </label>
          <label className="text-[11px] font-semibold text-muted-foreground">
            حامل
            <input
              value={carrier}
              onChange={(e) => setCarrier(e.target.value)}
              placeholder="پست، تیپاکس، …"
              className="mt-1 block w-28 rounded-lg border border-border bg-background px-2 py-1.5 text-sm text-foreground"
            />
          </label>
          <Button type="submit" size="sm" disabled={!code.trim() || advance.isPending}>
            {advance.isPending
              ? <Loader2 className="size-3.5 animate-spin" aria-hidden />
              : <Check className="size-3.5" aria-hidden />}
            ثبت ارسال
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => { setShipping(false); setCode(''); setCarrier('') }}
          >
            انصراف
          </Button>
          {!code.trim() && (
            <p className="w-full text-[11px] text-muted-foreground">
              بدون کد رهگیری، مشتری فقط کلمهٔ «ارسال‌شده» را می‌بیند.
            </p>
          )}
        </form>
      )}

      {advance.isError && (
        <p className="mt-2 text-xs text-destructive">
          {(advance.error as Error).message}
        </p>
      )}
      {renudge.isSuccess && (
        <p className="mt-2 text-xs text-muted-foreground">
          {renudge.data.sent ? 'اعلان فرستاده شد.' : 'اعلان فرستاده نشد — لاگ را ببینید.'}
        </p>
      )}

      {opened && (
        <div className="mt-3 border-t border-border pt-3">
          {detail.isLoading && (
            <p className="text-xs text-muted-foreground">در حال خواندن…</p>
          )}
          {detail.data && (
            <ul className="space-y-2">
              {detail.data.lines.map((line) => (
                <li key={line.id} className="text-xs">
                  <span className="font-bold">
                    {faDigits(line.qty)}× {line.product_name}
                  </span>
                  {/* The supplier link is the whole point of this screen: it
                      is what turns "a paid order" into "go buy this here". */}
                  {safeHref(line.supplier_url) ? (
                    <a
                      href={safeHref(line.supplier_url)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-0.5 block truncate text-primary underline"
                    >
                      {line.supplier ?? 'لینک فروشنده'}
                    </a>
                  ) : (
                    <span className="mt-0.5 block text-destructive">
                      لینک فروشنده ثبت نشده — دستی تهیه شود
                    </span>
                  )}
                  {/* Freeze this product's price while the operator buys
                      it. Before this button the sync could move the price
                      out from under an order that was already paid; the
                      `pinned` column existed but nothing could set it. */}
                  <PinLine productId={line.product_id} />
                  {/* ثبت خرید واقعی — مهاجرت ۰۰۴۴. */}
                  <BuyLine orderId={row.id} line={line} />
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </li>
  )
}

/**
 * ثبت خرید واقعی یک قلم — از کدام فروشنده، چقدر.
 *
 * ── چرا این فرم هست ────────────────────────────────────────────────
 * «تأمین» فقط تغییر وضعیت نبود؛ کاری که واقعاً رخ می‌دهد این است که
 * اپراتور به ترب/دیجی‌کالا می‌رود، کالا را می‌خرد و پول می‌دهد. تا
 * مهاجرت ۰۰۴۴ جایی برای ثبتش نبود: سود تخمین بود، و سفارشی که قیمت
 * فروشنده‌اش از قیمت مشتری بالاتر رفته بود با ضرر خاموش ارسال می‌شد.
 *
 * The margin shows the instant it is saved, and a LOSS is red. That is the
 * decision point: «این سفارش را با ضرر می‌فرستم یا با مشتری حرف می‌زنم؟»
 */
function BuyLine({ orderId, line }: { orderId: number; line: OrderLine }) {
  const qc = useQueryClient()
  const [open, setOpen] = useState(false)
  const [cost, setCost] = useState('')
  const [supplier, setSupplier] = useState(line.supplier ?? '')
  const [ref, setRef] = useState('')

  const buy = useMutation({
    mutationFn: () => adminApi.recordPurchase(orderId, {
      product_id: line.product_id,
      cost_toman: Number(cost.replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/\D/g, '')),
      supplier_name: supplier.trim() || undefined,
      supplier_ref: ref.trim() || undefined,
    }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin-order', orderId] })
      qc.invalidateQueries({ queryKey: ['admin-sourcing'] })
      // Keep the form open so the operator sees the margin of THIS line; a
      // close would hide the one number they just typed to learn.
    },
  })

  const res = buy.data
  // مبلغی که مشتری برای این قلم داد — پیش‌فرض فیلد خرید.
  const sold = line.qty * Number(line.unit_price)

  return (
    <div className="mt-1.5 rounded-lg bg-muted/40 px-2 py-1.5">
      {!open ? (
        <button type="button" onClick={() => setOpen(true)}
                className="text-[11px] font-semibold text-primary hover:underline">
          ثبت خرید این قلم
        </button>
      ) : (
        <form className="flex flex-wrap items-end gap-1.5"
              onSubmit={(e) => { e.preventDefault(); if (cost) buy.mutate() }}>
          <label className="text-[11px] font-semibold text-muted-foreground">
            خرید (تومان)
            <input value={cost} onChange={(e) => setCost(e.target.value)}
                   inputMode="numeric" dir="ltr" autoFocus
                   placeholder={String(sold)}
                   className="mt-0.5 block w-24 rounded border border-border bg-background px-1.5 py-1 text-xs" />
          </label>
          <label className="text-[11px] font-semibold text-muted-foreground">
            فروشنده
            <input value={supplier} onChange={(e) => setSupplier(e.target.value)}
                   className="mt-0.5 block w-28 rounded border border-border bg-background px-1.5 py-1 text-xs" />
          </label>
          <label className="text-[11px] font-semibold text-muted-foreground">
            شمارهٔ سفارش
            <input value={ref} onChange={(e) => setRef(e.target.value)} dir="ltr"
                   className="mt-0.5 block w-24 rounded border border-border bg-background px-1.5 py-1 text-xs" />
          </label>
          <Button type="submit" size="sm" disabled={!cost || buy.isPending}>
            {buy.isPending ? <Loader2 className="size-3 animate-spin" /> : <Check className="size-3" />}
            ثبت
          </Button>
        </form>
      )}

      {res && (
        <p className={`mt-1 text-[11px] font-bold ${res.loss ? 'text-destructive' : 'text-green-700 dark:text-green-400'}`}>
          {res.loss ? '⚠ ضرر: ' : 'سود: '}
          {faDigits(Math.abs(res.margin_toman))} تومان
          {' '}({faDigits(Math.abs(res.margin_pct))}٪) — فروش {faDigits(res.sold_toman)}،
          خرید {faDigits(res.cost_toman)}
        </p>
      )}
      {buy.isError && (
        <p className="mt-1 text-[11px] text-destructive">
          {(buy.error as Error).message}
        </p>
      )}
    </div>
  )
}

/** دکمهٔ «قفل قیمت» برای یک قلم. خاموش = قیمت با سینک حرکت می‌کند. */
function PinLine({ productId }: { productId: number }) {
  const [pinned, setPinned] = useState(false)
  const pin = useMutation({
    mutationFn: () => adminApi.pinProduct(productId, !pinned),
    onSuccess: (r) => setPinned(r.pinned),
  })
  return (
    <button
      type="button"
      onClick={() => pin.mutate()}
      disabled={pin.isPending}
      className="mt-1 text-[11px] font-semibold text-muted-foreground hover:text-primary"
    >
      {pinned ? '🔒 قیمت قفل شد — برای آزاد کردن بزنید' : 'قفل کردن قیمت این محصول'}
    </button>
  )
}

export function AdminSourcingPage() {
  const q = useQuery({
    queryKey: ['admin-sourcing'],
    queryFn: () => adminApi.sourcing(),
    refetchInterval: 60_000,
  })

  const rows = q.data?.items ?? []

  return (
    <div className="mx-auto max-w-6xl px-4 pb-24 pt-28 sm:px-6">
      <header className="mb-6">
        <h1 className="text-2xl font-extrabold tracking-tight">صف تأمین</h1>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          سفارش‌هایی که پرداختشان تأیید شده و باید کالا از فروشنده تهیه شود.
          قدیمی‌ترین بالا؛ هر قلم یک لینک خرید مستقیم دارد.
        </p>
      </header>

      <AdminNav />

      {q.isLoading && (
        <p className="mt-6 flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" aria-hidden /> در حال خواندن…
        </p>
      )}
      {q.isError && (
        <p className="mt-6 text-sm text-destructive">
          {(q.error as Error).message}
        </p>
      )}
      {q.isSuccess && rows.length === 0 && (
        // Says which empty this is. "No orders waiting" after the first real
        // sale would be the wrong thing to print if the query had failed —
        // and this project has been bitten by exactly that before.
        <p className="mt-6 rounded-2xl border border-border bg-card p-6 text-sm text-muted-foreground">
          هیچ سفارشی منتظر تأمین نیست.
        </p>
      )}

      {rows.length > 0 && (
        <ul className="mt-4 space-y-3">
          {rows.map((row) => <Row key={row.id} row={row} />)}
        </ul>
      )}
    </div>
  )
}