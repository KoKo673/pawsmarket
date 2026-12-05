import { ArrowRight, Loader2, Package, RefreshCw } from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'

import { Button } from '@/components/ui/button'
import { toPersianDigits } from '@/components/auth/phone'
import { faDate, faDigits, faPrice } from '@/lib/fa'
import { GATEWAYS, shopApi, type GatewayName } from '@/lib/shop-api'
import { OrderTimeline } from '@/components/OrderTimeline'
import { statusLabel } from '@/pages/MyOrdersPage'

/**
 * یک سفارش، با اقلام و پنجرهٔ تحویل.
 *
 * The delivery window appears here because it is the part of the order the
 * customer cannot otherwise recover: they chose it, and nothing was showing
 * it back to them.
 */
export function OrderDetailPage() {
  const { id } = useParams<{ id: string }>()

  const order = useQuery({
    queryKey: ['order', id],
    queryFn: () => shopApi.order(id!),
    enabled: !!id,
    retry: false,
  })

  if (order.isPending) {
    return <Shell><div className="grid place-items-center py-24">
      <Loader2 className="size-6 animate-spin text-muted-foreground" />
    </div></Shell>
  }

  if (order.isError || !order.data) {
    return (
      <Shell>
        <div className="rounded-3xl border border-border bg-muted/30 px-6 py-14 text-center">
          <Package className="mx-auto size-8 text-muted-foreground" />
          <p className="mt-3 text-sm font-semibold">این سفارش پیدا نشد</p>
          <Button asChild variant="outline" className="mt-4">
            <Link to="/orders">بازگشت به سفارشها</Link>
          </Button>
        </div>
      </Shell>
    )
  }

  const o = order.data

  return (
    <Shell>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-extrabold">سفارش #{faDigits(o.id)}</h2>
        <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-bold">
          {statusLabel(o.status)}
        </span>
      </div>

      <div className="mt-5">
        <OrderTimeline order={o} />
      </div>

      {o.can_repay && (
        <RepayButton orderId={o.id} />
      )}

      <dl className="mt-5 space-y-2 rounded-2xl border border-border bg-card p-4 text-sm">
        <Row label="تاریخ ثبت" value={faDate(o.created_at, true)} />
        {o.paid_at && <Row label="تاریخ پرداخت" value={faDate(o.paid_at, true)} />}
        {o.shipped_at && <Row label="تاریخ ارسال" value={faDate(o.shipped_at, true)} />}
        {o.delivered_at && <Row label="تاریخ تحویل" value={faDate(o.delivered_at, true)} />}
        {o.delivery_eta_days != null && (
          <Row label="زمان تحویل"
               value={`حدود ${o.delivery_eta_days.toLocaleString('fa-IR')} روز کاری`} />
        )}
        <Row label="نام گیرنده" value={o.contact_name} />
        <Row label="شماره تماس" value={toPersianDigits(o.contact_phone)} />
        {/* The shipping half of the address. It was never taken at
            checkout before 2026-12-05, so it is absent on older orders —
            and an absent row is better than «—» here, because «—» reads
            as information the customer can act on and it is not. */}
        {(o.province || o.city) && (
          <Row label="استان / شهر"
               value={[o.province, o.city].filter(Boolean).join('، ')} />
        )}
        {o.postal_code && (
          <Row label="کد پستی" value={o.postal_code} />
        )}
        <Row label="نشانی" value={o.address} />
        {o.note && <Row label="یادداشت" value={o.note} />}
      </dl>

      <h3 className="mb-2 mt-6 text-sm font-bold">اقلام</h3>
      <ul className="divide-y divide-border rounded-2xl border border-border bg-card">
        {o.items.map((it, i) => (
          <li key={i} className="flex items-baseline justify-between gap-3 p-3 text-sm">
            <span className="min-w-0 flex-1">
              <span className="line-clamp-2 font-semibold">{it.name}</span>
              <span className="mt-0.5 block text-xs text-muted-foreground">
                {it.qty.toLocaleString('fa-IR')} × {faPrice(it.unit_price)}
              </span>
            </span>
            <span className="font-bold">{faPrice(it.qty * it.unit_price)}</span>
          </li>
        ))}
      </ul>

      <div className="mt-4 flex items-baseline justify-between rounded-2xl border border-border bg-card p-4">
        <span className="text-sm font-semibold text-muted-foreground">جمع کل</span>
        <span className="text-lg font-extrabold text-primary">{faPrice(o.total_toman)}</span>
      </div>
    </Shell>
  )
}

/**
 * «ادامهٔ پرداخت» — راه خروج از وضعیت `pending`.
 *
 * ── چرا این دکمه باید باشد ─────────────────────────────────────────
 * صفحهٔ سفارش وضعیت را نشان می‌داد ولی برای `pending` هیچ کاری نداشت.
 * `shop.py` خودش نوشته بود «no repay route exists» — یعنی مشتری باید
 * سبد را از نو می‌ساخت و امیدوار بود درگاه این بار جواب بدهد. یک صفحهٔ
 * وضعیت که حالتی را نام می‌برد که مشتری نمی‌تواند از آن بیرون بیاید،
 * بن‌بست است با یک برچسب روی آن.
 *
 * انتخاب درگاه همان دو گزینهٔ سبد خرید است، با همان پیش‌فرض، تا مشتری
 * دو واژگان مختلف برای یک چیز نبیند.
 */
function RepayButton({ orderId }: { orderId: number }) {
  // Bale, not Zibal. Zibal in production still points at its public test
  // account (`ZIBAL_MERCHANT=zibal`), so a repay through it would be
  // refused by `settle_payment`'s sandbox guard — the customer would
  // complete a whole payment and the order would stay pending. Bale is
  // the gateway the first real purchase actually went through
  // (2026-12-05), so it is the default here.
  const [gateway, setGateway] = useState<GatewayName>('bale')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function go() {
    setBusy(true)
    setError('')
    try {
      const r = await shopApi.repay(orderId, gateway)
      // The gateway owns the next screen, exactly as at checkout. Nothing
      // is "paid" until it comes back through /order/result.
      window.location.assign(r.redirect_url)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'شروع پرداخت انجام نشد')
      setBusy(false)
    }
  }

  return (
    <div className="mt-4 rounded-2xl border border-primary/30 bg-primary/5 p-4">
      <p className="text-sm font-bold">این سفارش هنوز پرداخت نشده</p>
      <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
        پرداخت را کامل کنید تا سفارش شما آماده‌سازی شود. اگر پول از حسابتان
        کم شده و سفارش هنوز اینجاست، تا ۳۰ دقیقه دیگر دوباره بررسی کنید.
      </p>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <select
          aria-label="درگاه پرداخت"
          value={gateway}
          onChange={(e) => setGateway(e.target.value as GatewayName)}
          className="rounded-xl border border-border bg-card px-3 py-2 text-sm"
        >
          {GATEWAYS.map((g) => (
            <option key={g.value} value={g.value}>{g.label}</option>
          ))}
        </select>

        <Button disabled={busy} onClick={go}>
          {busy
            ? <Loader2 className="size-4 animate-spin" aria-hidden />
            : <RefreshCw className="size-4" aria-hidden />}
          ادامهٔ پرداخت
        </Button>
      </div>

      {error && (
        <p role="alert" className="mt-2 text-xs font-semibold text-destructive-text">
          {error}
        </p>
      )}
    </div>
  )
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <dt className="shrink-0 font-semibold text-muted-foreground">{label}</dt>
      <dd className="text-left">{value}</dd>
    </div>
  )
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="mx-auto max-w-3xl px-4 pb-24 pt-28 sm:px-6">
      <Link to="/orders"
            className="mb-6 inline-flex items-center gap-1.5 text-sm font-semibold text-muted-foreground hover:text-primary">
        <ArrowRight className="size-4" />
        سفارشهای من
      </Link>
      {children}
    </div>
  )
}