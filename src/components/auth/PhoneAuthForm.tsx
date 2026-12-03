import { ArrowRight, Loader2, RotateCcw } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'

import { OtpInput } from '@/components/auth/OtpInput'
import {
  formatPhoneForDisplay,
  isValidIranMobile,
  normalisePhone,
  toPersianDigits,
} from '@/components/auth/phone'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { authApi, setToken } from '@/lib/social-api'
import { useAuthStore } from '@/store/auth.store'

/**
 * ورود و ثبت‌نام با شماره موبایل.
 *
 * مسیر دوم است، نه جایگزین: `username + password` سر جایش می‌ماند. کاربر
 * با هر کدام راحت‌تر است انتخاب می‌کند، و کسی که شماره‌اش را نمی‌خواهد
 * بدهد هم می‌تواند حساب بسازد.
 *
 * دو مرحله: شماره، بعد کد. `purpose` در مرحلهٔ اول تعیین می‌شود —
 * «signup» حساب می‌سازد اگر نبود، «login» فقط وارد می‌کند. سرور هر دو
 * را به یک شکل پاسخ می‌دهد (بدون افشای وجود شماره)، پس فرانت از روی
 * پاسخ حدس نمی‌زند؛ فقط `is_new` را بعد از تأیید موفق می‌بیند.
 */
export function PhoneAuthForm() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const next = params.get('next') || '/'
  const hydrate = useAuthStore((s) => s.hydrate)

  const [stage, setStage] = useState<'phone' | 'code'>('phone')
  const [phone, setPhone] = useState('')
  const [code, setCode] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)

  // شمارش معکوس ارسال دوباره — ۶۰ ثانیه، همان که در طرح بود.
  const [resendIn, setResendIn] = useState(0)
  // CAPTCHA state. `challenge` is what the server handed us; `answer` is
  // what the person typed. Both null when the deployment has it off — the
  // form must look identical in that case, not show an empty box.
  const [challenge, setChallenge] = useState<
    { id: string; image_b64: string; image_mime: string } | null
  >(null)
  const [answer, setAnswer] = useState('')
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null)

  useEffect(() => {
    if (resendIn <= 0) return
    timerRef.current = setInterval(() => {
      setResendIn((s) => (s <= 1 ? 0 : s - 1))
    }, 1000)
    return () => { if (timerRef.current) clearInterval(timerRef.current) }
  }, [resendIn])

  const normalised = normalisePhone(phone)
  const phoneOk = isValidIranMobile(phone)

  async function requestCode(e?: React.FormEvent) {
    e?.preventDefault()
    setError(null)
    setNotice(null)
    if (!phoneOk) {
      setError('شماره موبایل معتبر نیست؛ مثل ۰۹۱۲۳۴۵۶۷۸۹')
      return
    }
    setBusy(true)
    try {
      /* هدف از همان اول «signup» است: سرور اگر شماره حساب داشته باشد
         کد ورود می‌فرستد، و اگر نداشته باشد کد ثبت‌نام. یعنی کاربر
         لازم نیست بداند حساب دارد یا نه — و همین «نمی‌داند» همان چیزی
         است که شمارش شماره را غیرممکن می‌کند. */
      await authApi.otpRequest(
        normalised,
        'signup',
        challenge && answer ? { id: challenge.id, answer } : undefined,
      )
      setStage('code')
      setCode('')
      setResendIn(60)
      setNotice(`کد به ${formatPhoneForDisplay(normalised)} فرستاده شد`)
    } catch (err) {
      // 428 is the server asking for a puzzle rather than refusing. Fetch
      // one and stay on this screen — the message alone would leave the
      // customer with a form they cannot submit, which is the dead end
      // `test_shop.py` complains about elsewhere.
      const message = err instanceof Error ? err.message : ''
      if (/کد تصویر|428/.test(message) || message.includes('پیش‌نیاز')) {
        const fresh = await authApi.captchaNew()
        if (fresh) {
          setChallenge(fresh)
          setAnswer('')
          setError('برای ارسال دوباره، پاسخ تصویر را وارد کنید')
        } else {
          setError(message)
        }
      } else {
        setError(message || 'ارسال کد انجام نشد')
      }
    } finally {
      setBusy(false)
    }
  }

  async function verify(fullCode: string) {
    setError(null)
    setBusy(true)
    try {
      const r = await authApi.otpVerify(normalised, fullCode, 'signup')
      // توکن را همان‌جا می‌نشانیم و store را تازه می‌کنیم، تا کاربر
      // بدون یک درخواست اضافه به /me مستقیم وارد شود.
      setToken(r.token)
      await hydrate()
      // A brand-new account lands on /welcome to choose its name. Going
      // straight to /me was voice note 02's complaint: the first thing a
      // new customer saw was `user_09123456789`.
      navigate(r.is_new ? '/welcome' : next, { replace: true })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'کد تأیید نشد')
      setCode('')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-4">
      {stage === 'phone' ? (
        <form onSubmit={requestCode} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="otp-phone">شماره موبایل</Label>
            <Input
              id="otp-phone"
              type="text"
              value={phone}
              /* هر چیزی که وارد فیلد شود — تایپ، paste، یا پرکردن خودکار
                 مرورگر — از همین یک مسیر می‌گذرد و با ارقام فارسی
                 نمایش داده می‌شود. `autoComplete="tel"` معمولاً لاتین
                 می‌آورد؛ بدون این تبدیل، دو حالت نمایشی داشتیم. */
              onChange={(e) => setPhone(toPersianDigits(e.target.value))}
              placeholder="۰۹۱۲ ۳۴۵ ۶۷۸۹"
              /* `dir="ltr"` حیاتی است: بدون آن «۰۹۱۲…» در چیدمان راست‌به‌چپ
                 وارونه نمایش داده می‌شود و کاربر عدد اشتباه می‌خواند. */
              dir="ltr"
              inputMode="numeric"
              autoComplete="tel"
              autoFocus
              aria-describedby="otp-phone-hint"
            />
            {/* `phone.length` نه `normalised.length`: با ارقام فارسی،
                `normalisePhone` همان طول را دارد ولی `phone` آن چیزی است
                که کاربر می‌بیند — و این خط باید هم‌زمان با فیلد باشد. */}
            {phone.length > 0 && (
              <p id="otp-phone-hint" className="text-[11px] text-muted-foreground">
                {phoneOk
                  ? `کد به ${formatPhoneForDisplay(normalised)} فرستاده می‌شود`
                  : 'شماره باید با ۰۹ شروع شود و ۱۱ رقم باشد'}
              </p>
            )}
          </div>

          {/*
            The puzzle only exists once the server has asked for one. It is
            rendered from data, never from an <img src> URL, and the answer
            is posted with the next request — so a person who solves it and
            clicks again succeeds without a second round trip.
          */}
          {challenge && (
            <div className="space-y-2 rounded-2xl border border-border bg-muted/40 p-3">
              <Label htmlFor="otp-captcha" className="text-xs">
                برای ادامه، عدد تصویر را وارد کنید
              </Label>
              <img
                alt="کد امنیتی"
                className="mx-auto rounded-lg border border-border"
                src={`data:${challenge.image_mime};base64,${challenge.image_b64}`}
              />
              <Input
                id="otp-captcha"
                value={answer}
                onChange={(e) => setAnswer(e.target.value)}
                inputMode="numeric"
                dir="ltr"
                autoComplete="off"
                placeholder="پاسخ"
              />
            </div>
          )}

          {error && <ErrorLine message={error} />}

          <Button type="submit" size="lg" className="w-full gap-2"
                  disabled={busy || !phoneOk || (!!challenge && !answer.trim())}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : <ArrowRight className="size-4" />}
            دریافت کد
          </Button>
        </form>
      ) : (
        <div className="space-y-4">
          <div className="space-y-3 text-center">
            <p className="text-sm text-muted-foreground">
              کد شش‌رقمی را وارد کنید
            </p>
            {/* شماره‌ای که کد به آن رفت، با دکمهٔ برگشت — تا کاربری که
                شمارهٔ اشتباه زده گیر نکند و مجبور نشود صفحه را نبندد. */}
            <button
              type="button"
              onClick={() => { setStage('phone'); setError(null); setNotice(null) }}
              className="text-sm font-bold text-primary hover:underline"
            >
              {formatPhoneForDisplay(normalised)}، تغییر شماره
            </button>
          </div>

          <OtpInput
            value={code}
            onChange={setCode}
            onComplete={(full) => void verify(full)}
            disabled={busy}
            label="کد پیامک"
          />

          {busy && (
            <p className="flex items-center justify-center gap-2 text-sm font-semibold text-muted-foreground">
              <Loader2 className="size-4 animate-spin" />
              در حال بررسی…
            </p>
          )}

          {!busy && notice && !error && (
            <p role="status" className="text-center text-xs text-muted-foreground">
              {notice}
            </p>
          )}

          {error && <ErrorLine message={error} />}

          <div className="text-center">
            {resendIn > 0 ? (
              <p className="text-xs text-muted-foreground">
                ارسال دوباره تا {toFa(resendIn)} ثانیه دیگر
              </p>
            ) : (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="gap-1.5"
                disabled={busy}
                onClick={() => void requestCode()}
              >
                <RotateCcw className="size-3.5" />
                ارسال دوبارهٔ کد
              </Button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

/** خطا با `role="alert"` تا screen reader همان لحظه اعلامش کند. */
function ErrorLine({ message }: { message: string }) {
  return (
    <p
      role="alert"
      className="rounded-xl bg-destructive/10 px-4 py-3 text-sm font-semibold text-destructive-text"
    >
      {message}
    </p>
  )
}

function toFa(n: number): string {
  return String(n).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)])
}
