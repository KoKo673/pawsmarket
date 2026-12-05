import { Check, KeyRound, Loader2, Mail, MessageSquare, PawPrint } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { digitsOnly, normalisePhone, toPersianDigits } from '@/components/auth/phone'
import { authApi } from '@/lib/social-api'

/**
 * بازیابی رمز — با پیامک یا ایمیل.
 *
 * Why both, and why the answer to each looks the same:
 *
 * A phone must already be *verified* (`phone_verified_at`), and the
 * temporary password goes to it by SMS — never into the response. An
 * address must already be proven the same way (`email_verified_at`, set
 * only by opening the link we mailed), and what arrives is a single-use
 * link whose page asks for the new password. Neither channel can be
 * opened by merely typing a string, and neither response says whether the
 * account exists.
 *
 * The email path was taken out once, and correctly: no SMTP existed and
 * every account's email column was empty, so the screen drew a password
 * nobody could receive. Resend went live on 2026-11-28 and addresses can
 * be attached and proven from «حساب من», so the path is real again — but
 * the copy has to say that, or a person with no address on file picks it
 * and waits for a mail that was never going to be sent.
 */
type Mode = 'phone' | 'email'

export function ForgotPasswordPage() {
  const [mode, setMode] = useState<Mode>('phone')
  const [phone, setPhone] = useState('')
  const [email, setEmail] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError(null)

    if (mode === 'phone') {
      if (digitsOnly(phone).length < 10) {
        setError('شمارهٔ موبایل را کامل وارد کنید')
        return
      }
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError('ایمیل را کامل و درست بنویسید')
      return
    }

    setBusy(true)
    try {
      // Normalised, not raw. The server has its own normaliser, but sending
      // «۰۹۱۲…» or «+98912…» as typed means a typo in a separator reaches
      // the server as a *different* string than the one the account was
      // registered with — and the answer is the same «اگر ثبت شده باشد»
      // silence, which looks like success.
      await authApi.recover(
        mode === 'phone'
          ? { phone: normalisePhone(phone) }
          : { email: email.trim() },
      )
      setDone(true)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'مشکلی پیش آمد')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mx-auto w-full max-w-md px-4 pb-20 pt-28 sm:px-6">
      <div data-motion-section className="glass rounded-3xl p-8 shadow-lifted">
        <div data-motion-item className="mb-7 text-center">
          <span className="mx-auto grid size-14 place-items-center rounded-2xl bg-primary text-primary-foreground shadow-glow">
            <KeyRound className="size-7" />
          </span>
          <h1 className="mt-4 text-2xl font-extrabold tracking-tight">
            بازیابی رمز عبور
          </h1>
          <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
            رمز تازه را با پیامک بگیرید، یا پیوند تعیین رمز را به ایمیل
            تأییدشده‌تان بفرستیم.
          </p>
        </div>

        {done ? (
          <div data-motion-item className="space-y-4">
            <div className="rounded-2xl border border-accent/30 bg-accent/10 p-4 text-center">
              {mode === 'phone'
                ? <MessageSquare className="mx-auto size-7 text-accent" aria-hidden="true" />
                : <Mail className="mx-auto size-7 text-accent" aria-hidden="true" />}
              <p className="mt-2 text-sm font-bold text-tide-800">
                {mode === 'phone'
                  ? 'اگر این شماره در پازمارکت ثبت شده باشد، رمز تازه پیامک شد'
                  : 'اگر این ایمیل تأییدشده باشد، پیوند تعیین رمز فرستاده شد'}
              </p>
              <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                {mode === 'phone'
                  ? 'پیامک ممکن است چند دقیقه طول بکشد. با رمز جدید وارد شوید و بعد از «حساب من» رمز دلخواهتان را بگذارید.'
                  : 'فرستنده «پازمارکت» است. اگر نبود، پوشهٔ هرزنامه را هم ببینید. پیوند یک بار و ۳۰ دقیقه کار می‌کند.'}
              </p>
            </div>

            <Button asChild size="lg" className="w-full">
              <Link to="/login">رفتن به صفحه‌ی ورود</Link>
            </Button>

            <p className="text-center text-xs text-muted-foreground">
              {mode === 'phone' ? 'پیامک' : 'ایمیل'} نرسید؟ مطمئن شوید همان{' '}
              {mode === 'phone' ? 'شماره' : 'آدرسی'} است که ثبت کرده‌اید، و{' '}
              <Link to="/support" className="font-bold text-primary hover:underline">
                به پشتیبانی پیام بدهید
              </Link>
              .
            </p>
          </div>
        ) : (
          <form onSubmit={submit} className="space-y-4">
            <div data-motion-item className="grid grid-cols-2 gap-2 rounded-2xl bg-muted p-1">
              <button
                type="button"
                onClick={() => { setMode('phone'); setError(null) }}
                aria-pressed={mode === 'phone'}
                className={`rounded-xl px-3 py-2 text-sm font-bold transition ${
                  mode === 'phone'
                    ? 'bg-background text-foreground shadow-sm'
                    : 'text-muted-foreground'
                }`}
              >
                پیامک
              </button>
              <button
                type="button"
                onClick={() => { setMode('email'); setError(null) }}
                aria-pressed={mode === 'email'}
                className={`rounded-xl px-3 py-2 text-sm font-bold transition ${
                  mode === 'email'
                    ? 'bg-background text-foreground shadow-sm'
                    : 'text-muted-foreground'
                }`}
              >
                ایمیل
              </button>
            </div>

            {mode === 'phone' ? (
              <div data-motion-item className="space-y-2">
                <Label htmlFor="rp">شمارهٔ موبایل</Label>
                {/* ── ارقام فارسی، و همان چیزی که دیده می‌شود ────────────
                    This field used to be `dir="ltr"` with a Persian
                    placeholder («۰۹۱۲۳۴۵۶۷۸۹») — three contradictions in
                    one input: the rest of the page is RTL, the placeholder
                    was Persian, and the caret sat on the wrong side. And
                    the value a customer typed in Persian digits was thrown
                    away by `\D` before it was even validated.

                    Now: `dir="ltr"` stays because a phone number reads
                    left-to-right, but the DIGITS shown are Persian, which
                    is what an Iranian user types on a Persian keyboard and
                    what every other phone field in this project shows. The
                    value is converted back to Latin for the request —
                    display and wire format are separate decisions. */}
                <Input
                  id="rp"
                  value={toPersianDigits(phone)}
                  onChange={(e) => setPhone(digitsOnly(e.target.value).slice(0, 11))}
                  placeholder="۰۹۱۲۳۴۵۶۷۸۹"
                  dir="ltr"
                  inputMode="numeric"
                  autoComplete="tel"
                  required
                />
              </div>
            ) : (
              <div data-motion-item className="space-y-2">
                <Label htmlFor="re">ایمیل</Label>
                <Input
                  id="re"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  dir="ltr"
                  autoComplete="email"
                  required
                />
              </div>
            )}

            {error && (
              <p data-motion-item role="alert"
                 className="rounded-xl bg-destructive/10 px-4 py-3 text-sm font-semibold text-destructive-text">
                {error}
              </p>
            )}

            <Button data-motion-item type="submit" size="lg"
                    className="w-full gap-2" disabled={busy}>
              {busy
                ? <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                : mode === 'phone'
                  ? <MessageSquare className="size-4" aria-hidden="true" />
                  : <Mail className="size-4" aria-hidden="true" />}
              {mode === 'phone' ? 'ارسال رمز با پیامک' : 'ارسال پیوند با ایمیل'}
            </Button>

            <p className="text-center text-sm text-muted-foreground">
              رمزتان را به یاد آوردید؟{' '}
              <Link to="/login" className="font-bold text-primary hover:underline">
                وارد شوید
              </Link>
            </p>
          </form>
        )}
      </div>

      {done && (
        <p data-motion-item className="mt-6 flex items-start gap-2 text-xs leading-relaxed text-muted-foreground">
          <Check className="mt-0.5 size-3.5 shrink-0 text-accent" aria-hidden="true" />
          به‌خاطر امنیت، همهٔ دستگاه‌هایی که با این حساب وارد بودند از حساب
          خارج شدند.
        </p>
      )}
      {!done && (
        <p data-motion-item className="mt-6 flex items-start gap-2 text-xs leading-relaxed text-muted-foreground">
          <PawPrint className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden="true" />
          بازیابی با ایمیل فقط وقتی کار می‌کند که آدرس را از «حساب من» اضافه و
          تأیید کرده باشید. اگر شماره‌تان عوض شده، از پشتیبانی بخواهید.
        </p>
      )}
    </div>
  )
}
