/**
 * تقویم فعالیت — همان دادهٔ «روز به روز»، در قالب یک ماه.
 *
 * ── چرا این کامپوننت، و چرا بدون کتابخانه ────────────────────────────
 * یکی از کارهای باز پروژه: «داشبورد: تقویم ندارد». جدول روزبه‌روز عدد
 * می‌دهد، ولی نمی‌شود از آن دید که کدام روز شلوغ بوده — یک نگاه به یک
 * تقویم این را می‌گوید و یک ستون عدد نه.
 *
 * هیچ کتابخانهٔ تقویم اضافه نشد: شمسی‌سازی از قبل در پروژه هست
 * (`toJalali`/`faDigits`) و یک تقویم ماهانه چیزی بیش از چیدن خانه‌ها
 * نیست. کتابخانه یعنی ۴۰ کیلوبایت و یک API تازه برای کاری که اینجا
 * ۳۰ خط است.
 *
 * ── چرا شمسی، نه میلادی ─────────────────────────────────────────────
 * کاربر ایرانی است و تاریخ میلادی برایش بی‌معناست. `day` از API با
 * شکل `YYYY-MM-DD` (میلادی) می‌آید؛ تبدیل همین‌جا انجام می‌شود.
 */
import { useMemo } from 'react'
import { faDigits, toJalali } from '@/lib/fa'

export interface DayPoint {
  day: string          // YYYY-MM-DD, میلادی
  humans: number
  visitors: number
  bots: number
}

const WEEKDAYS = ['ش', 'ی', 'د', 'س', 'چ', 'پ', 'ج']

/** شدت رنگ از صفر تا چهار پله، بر اساس بیشترین مقدار ماه. */
function level(value: number, max: number): number {
  if (value <= 0) return 0
  if (max <= 0) return 1
  const r = value / max
  if (r < 0.25) return 1
  if (r < 0.5) return 2
  if (r < 0.75) return 3
  return 4
}

const TONE = [
  'bg-muted/30',
  'bg-primary/15',
  'bg-primary/30',
  'bg-primary/55',
  'bg-primary/80',
] as const

export function ActivityCalendar({ days }: { days: DayPoint[] }) {
  const { max, months } = useMemo(() => {
    const byKey = new Map(days.map((d) => [d.day, d]))
    const peak = days.reduce((m, d) => Math.max(m, d.humans), 0)

    // Group by Jalali month so a month boundary does not paint two months
    // into one grid — the first version of this would have.
    const groups = new Map<string, { label: string; cells: (DayPoint | null)[] }>()
    for (const d of days) {
      const [jy, jm, jd] = toJalali(d.day)
      const key = `${jy}-${jm}`
      if (!groups.has(key)) {
        // 0 = Sunday in JS; the Jalali week also starts on Saturday, and
        // `Date.UTC` here is only used to learn the weekday, never shown.
        groups.set(key, { label: `${jm}/${jy}`, cells: [] })
      }
      const g = groups.get(key)!
      // Pad the first row so day 1 lands under the right weekday.
      if (g.cells.length === 0) {
        const wd = new Date(`${d.day}T00:00:00Z`).getUTCDay() // 0=Sun..6=Sat
        const pad = (wd + 1) % 7 // Saturday=0
        for (let i = 0; i < pad; i++) g.cells.push(null)
      }
      g.cells.push(byKey.get(d.day) ?? null)
      void jd
    }

    return {
      max: peak,
      months: [...groups.entries()].map(([key, g]) => ({ key, ...g })),
    }
  }, [days])

  if (!months.length) {
    return (
      <p className="rounded-2xl border border-border p-4 text-sm text-muted-foreground">
        هنوز داده‌ای برای تقویم نیست.
      </p>
    )
  }

  return (
    <div className="space-y-4">
      {months.map((m) => (
        <section key={m.key} aria-label={`تقویم ${m.label}`}>
          <h3 className="mb-2 text-xs font-semibold text-muted-foreground">
            {m.label}
          </h3>
          <div className="grid grid-cols-7 gap-1">
            {WEEKDAYS.map((w) => (
              <div key={w} className="pb-1 text-center text-[10px] text-muted-foreground">
                {w}
              </div>
            ))}
            {m.cells.map((c, i) => {
              if (!c) return <div key={`p${i}`} />
              const n = level(c.humans, max)
              return (
                <div
                  key={c.day}
                  className={`flex aspect-square flex-col items-center justify-center rounded-md text-[10px] ${TONE[n]}`}
                  title={`${c.day} — ${c.humans} بازدید انسان`}
                >
                  <span className="font-semibold">{faDigits(toJalali(c.day)[2])}</span>
                  {c.humans > 0 && (
                    <span className="text-[9px] text-muted-foreground">
                      {faDigits(c.humans)}
                    </span>
                  )}
                </div>
              )
            })}
          </div>
        </section>
      ))}
      <p className="text-[11px] text-muted-foreground">
        رنگ تیره‌تر = بازدید انسان بیشتر. بیشینهٔ این بازه: {faDigits(max)}
      </p>
    </div>
  )
}
