import { Check, KeyRound, Loader2, PawPrint } from 'lucide-react'
import { useMemo, useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { authApi } from '@/lib/social-api'

const MIN_LENGTH = 8

export function ResetEmailPage() {
  const [params] = useSearchParams()
  const token = useMemo(() => params.get('token') ?? '', [params])
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    setError(null)
    if (!token) {
      setError('این پیوند کامل نیست. لطفاً دوباره از صفحهٔ «فراموشی رمز» درخواست بازیابی بدهید.')
      return
    }
    if (password.length < MIN_LENGTH) {
      setError(`رمز باید دست‌کم ${MIN_LENGTH} نویسه باشد؛ رمزی تازه و بلندتر انتخاب کنید.`)
      return
    }
    if (password !== confirm) {
      setError('دو رمز با هم یکی نیستند؛ هر دو را یکسان وارد کنید.')
      return
    }

    setBusy(true)
    try {
      await authApi.recoverWithEmail(token, password)
      setDone(true)
    } catch (err) {
      setError(err instanceof Error ? err.message
          : 'این پیوند معتبر نیست یا منقضی شده است؛ برای گرفتن پیوند تازه از صفحهٔ «فراموشی رمز» دوباره درخواست بدهید.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mx-auto w-full max-w-md px-4 pb-20 pt-28 sm:px-6">
      <div className="glass rounded-3xl p-8 shadow-lifted">
        <div className="mb-7 text-center">
          <span className="mx-auto grid size-14 place-items-center rounded-2xl bg-primary text-primary-foreground shadow-glow">
            <KeyRound className="size-7" />
          </span>
          <h1 className="mt-4 text-2xl font-extrabold tracking-tight">بازیابی رمز عبور</h1>
          <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
            رمز تازهٔ حساب پازمارکت را انتخاب کنید.
          </p>
        </div>

        {done ? (
          <div className="space-y-4 text-center">
            <div className="rounded-2xl border border-accent/30 bg-accent/10 p-4">
              <Check className="mx-auto size-7 text-accent" aria-hidden="true" />
              <p className="mt-2 text-sm font-bold text-tide-800">رمز شما تغییر کرد</p>
              <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                اکنون می‌توانید با نام کاربری و رمز تازه وارد شوید.
              </p>
            </div>
            <Button asChild size="lg" className="w-full">
              <Link to="/login">رفتن به صفحهٔ ورود</Link>
            </Button>
          </div>
        ) : (
          <form onSubmit={submit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="reset-password">رمز تازه</Label>
              <Input id="reset-password" type="password" value={password}
                onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" required />
              <p className="text-xs text-muted-foreground">دست‌کم {MIN_LENGTH} نویسه.</p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="reset-confirm">تکرار رمز</Label>
              <Input id="reset-confirm" type="password" value={confirm}
                onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" required />
            </div>
            {error && <p role="alert" className="rounded-xl bg-destructive/10 px-4 py-3 text-sm font-semibold text-destructive-text">{error}</p>}
            <Button type="submit" size="lg" className="w-full gap-2" disabled={busy}>
              {busy ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <KeyRound className="size-4" aria-hidden="true" />}
              تعیین رمز تازه
            </Button>
          </form>
        )}
      </div>
      {!done && <p className="mt-6 flex items-start gap-2 text-xs leading-relaxed text-muted-foreground">
        <PawPrint className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden="true" />
        این پیوند فقط یک بار و به مدت ۳۰ دقیقه معتبر است.
      </p>}
    </div>
  )
}
