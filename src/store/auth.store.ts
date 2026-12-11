import { create } from 'zustand'

import { ApiError } from '@/lib/api'
import { authApi, getToken, setToken, socialApi, type AuthUser } from '@/lib/social-api'

/**
 * `unknown` = we hold a token but could not reach the server to check it.
 *
 * It is NOT `anon`: clearing the session on a dropped connection signs the
 * customer out for a network blip. It is also not `authed`: we do not know
 * the user's details. The guards treat it like `loading` — wait, offer a
 * retry — rather than like a logged-out visitor.
 */
type AuthStatus = 'loading' | 'anon' | 'authed' | 'unknown'

interface AuthState {
  status: AuthStatus
  user: AuthUser | null
  /**
   * Pets owned by the signed-in user.
   *
   * The API used to answer "which pet am I acting as?" by taking the caller's
   * lowest-id pet, which is wrong the moment someone owns two — the follow
   * button then acted as, and reported the counts of, the wrong animal. The
   * client now sends `?as=<id>` explicitly, so it needs to know the ids.
   */
  myPets: { id: number; name: string }[]
  /** The pet the app is currently browsing as; defaults to the first. */
  activePetId: number | null
  setActivePetId: (petId: number | null) => void
  /** یک‌بار در App صدا زده می‌شود: توکن ذخیره‌شده را با /me راستی‌آزمایی می‌کند */
  hydrate: () => Promise<void>
  login: (username: string, password: string) => Promise<void>
  register: (username: string, password: string, displayName?: string,
             email?: string) => Promise<void>
  logout: () => Promise<void>
}

/**
 * Pets of the signed-in user.
 *
 * Best effort: a failure here only costs the `?as=` hint, and every endpoint
 * still falls back to the user's first pet, so this must never throw.
 */
async function loadMyPets(): Promise<{ id: number; name: string }[]> {
  try {
    const { items } = await socialApi.myPets()
    return items ?? []
  } catch {
    return []
  }
}

/**
 * وضعیت احراز هویت — توکن در localStorage (کلید pawsmarket-auth-token)
 * و کاربر با هر بار لود از سرور راستی‌آزمایی می‌شود (نه اعتماد کورکورانه).
 */
export const useAuthStore = create<AuthState>((set) => ({
  status: 'loading',
  user: null,
  myPets: [],
  activePetId: null,

  setActivePetId: (activePetId) => set({ activePetId }),

  hydrate: async () => {
    if (!getToken()) {
      set({ status: 'anon', user: null, myPets: [], activePetId: null })
      return
    }
    try {
      const { user } = await authApi.me()
      const myPets = await loadMyPets()
      set({
        status: 'authed',
        user,
        myPets,
        activePetId: myPets[0]?.id ?? null,
      })
    } catch (err) {
      // ── Only a 401 means the token is bad ────────────────────────
      // This used to clear the token on ANY failure, so a dropped
      // connection, a 502 during a deploy, or a phone that lost signal for
      // a second signed the customer out and they had to log in again with
      // an SMS code that may not even arrive.
      //
      // `request()` already separates the two: a transport failure is
      // `ApiError('اتصال به سرور برقرار نشد', 0)`, and an HTTP error
      // carries its status. So the token is only discarded when the server
      // actually said it is not valid.
      //
      // Measured 2026-10-15 and recorded then; the code still cleared on
      // every error on 2026-12-11, which is why this is now explicit.
      const status = err instanceof ApiError ? err.status : 0
      if (status === 401 || status === 403) {
        setToken(null)
        set({ status: 'anon', user: null, myPets: [], activePetId: null })
      } else {
        // Keep the session. `status: 'authed'` with the cached user would
        // claim knowledge we do not have, so stay 'unknown' — the UI shows
        // a retry rather than a login form.
        set({ status: 'unknown' })
      }
    }
  },

  login: async (username, password) => {
    const { token, user } = await authApi.login(username, password)
    setToken(token)
    const myPets = await loadMyPets()
    set({ status: 'authed', user, myPets, activePetId: myPets[0]?.id ?? null })
  },

  register: async (username, password, displayName, email) => {
    const { token, user } = await authApi.register(username, password,
                                                   displayName, email)
    setToken(token)
    const myPets = await loadMyPets()
    set({ status: 'authed', user, myPets, activePetId: myPets[0]?.id ?? null })
  },

  logout: async () => {
    try {
      await authApi.logout()
    } catch {
      /* حتی اگر سرور جواب نده، خروج محلی انجام می‌شود */
    }
    setToken(null)
    set({ status: 'anon', user: null, myPets: [], activePetId: null })
  },
}))
