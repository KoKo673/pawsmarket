import { CheckCircle2, Loader2, Mail, XCircle } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'

import { Button } from '@/components/ui/button'
import { authApi } from '@/lib/social-api'

/**
 * تأیید ایمیل — نیمهٔ گمشدهٔ لینک تأیید.
 *
 * The backend has issued `/verify-email?token=…` links since the email
 * channel landed, and `POST /api/auth/email/verify` has been there to
 * redeem them. This page did not exist, so every confirmation mail in
 * production opened a 404 — the one flow where a broken link is invisible
 * to us, because the person who finds out is a customer who cannot finish
 * signing up.
 *
 * The POST happens once, on mount, guarded by a ref: React 18 runs effects
 * twice in development, and the token is deliberately single-use — a
 * second redemption answers 400 and the customer would see "this link has
 * expired" for a link that worked a moment earlier.
 */
export function VerifyEmailPage() {
  const [params] = useSearchParams()
  const token = useMemo(() => params.get('token') ?? '', [params])
  const [state, setState] = useState<'checking' | 'ok' | 'failed'>('checking')
  const [email, setEmail] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const started = useRef(false)

  useEffect(() => {
    if (started.current) return
    started.current = true

    if (!token) {
      setState('failed')
      setMessage('پیوند تأیید ناقص است')
      return
    }

    let cancelled = false
    void (async () => {
      try {
        const res = await authApi.verifyEmail(token)
        if (cancelled) return
        setEmail(res.email ?? null)
        setState('ok')
      } catch (err) {
        if (cancelled) return
        setState('failed')
        setMessage(err instanceof Error ? err.message
          : 'این پیوند معتبر نیست یا منقضی شده است')
      }
    })()
    return () => { cancelled = true }
  }, [token])

  return (
    <div className="mx-auto w-full max-w-md px-4 pb-20 pt-28 sm:px-6">
      <div className="glass rounded-3xl p-8 shadow-lifted">
        <div className="mb-7 text-center">
          <span className="mx-auto grid size-14 place-items-center rounded-2xl bg-primary text-primary-foreground shadow-glow">
            <Mail className="size-7" aria-hidden="true" />
          </span>
          <h1 className="mt-4 text-2xl font-extrabold tracking-tight">
            تأیید ایمیل
          </h1>
        </div>

        {state === 'checking' && (
          <p role="status" className="flex items-center justify-center gap-2 py-4 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            در حال تأیید…
          </p>
        )}

        {state === 'ok' && (
          <div className="space-y-4 text-center">
            <div className="rounded-2xl border border-accent/30 bg-accent/10 p-4">
              <CheckCircle2 className="mx-auto size-7 text-accent" aria-hidden="true" />
              <p className="mt-2 text-sm font-bold">ایمیل شما تأیید شد</p>
              {email && (
                <p dir="ltr" className="mt-1 text-xs text-muted-foreground">{email}</p>
              )}
              <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                از این پس می‌توانید با همین ایمیل رمز عبور را بازیابی کنید.
              </p>
            </div>
            <Button asChild size="lg" className="w-full">
              <Link to="/me">رفتن به حساب من</Link>
            </Button>
          </div>
        )}

        {state === 'failed' && (
          <div className="space-y-4 text-center">
            <div className="rounded-2xl border border-destructive/30 bg-destructive/10 p-4">
              <XCircle className="mx-auto size-7 text-destructive-text" aria-hidden="true" />
              <p className="mt-2 text-sm font-bold text-destructive-text">
                تأیید انجام نشد
              </p>
              <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                {message}
              </p>
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">
              پیوندهای تأیید یک بار مصرف‌اند و یک ساعت اعتبار دارند. برای
              گرفتن پیوند تازه، از صفحهٔ حساب خود دوباره درخواست دهید.
            </p>
            <Button asChild size="lg" variant="outline" className="w-full">
              <Link to="/me">رفتن به حساب من</Link>
            </Button>
          </div>
        )}
      </div>
    </div>
  )
}
