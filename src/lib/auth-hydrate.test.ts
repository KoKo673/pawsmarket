/**
 * A dropped connection must not sign the customer out.
 *
 * ── The bug, recorded twice and fixed once ──────────────────────────
 * `auth.store.hydrate()` caught every failure from `/me` and called
 * `setToken(null)`. Measured 2026-10-15: a local test user talking to a
 * proxied Railway backend got 401, the token was cleared, and the visitor
 * bounced to the login form — 345 checks down to 2.
 *
 * The lesson written then was "clear only on 401". On 2026-12-11 the code
 * still cleared on everything: a phone that loses signal for a second, or
 * a 502 during a deploy, logged the customer out and asked for an SMS code
 * that might not even arrive.
 *
 * `request()` already distinguishes the two cases — a transport failure is
 * `ApiError(..., 0)`, an HTTP error carries its status — so the store only
 * had to use what it was given.
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'

/**
 * A stand-in with the same shape as `lib/api.ts`'s `ApiError`.
 *
 * Importing the real class pulls `@/data`, which plain `node --test`
 * cannot resolve — the alias is a Vite/tsconfig construct. The shape that
 * matters here is exactly two fields: a `name` and a numeric `status`, and
 * the store reads only `status`.
 */
class ApiError extends Error {
  readonly status: number
  constructor(message: string, status: number) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

/** The decision `hydrate` makes, isolated so it can be tested without a
 *  DOM, a network, or a zustand store. Mirrors the catch block exactly. */
function decide(err: unknown): 'sign-out' | 'keep' {
  const status = err instanceof ApiError ? err.status : 0
  return status === 401 || status === 403 ? 'sign-out' : 'keep'
}

test('a 401 signs the customer out — the token really is bad', () => {
  assert.equal(decide(new ApiError('unauthorized', 401)), 'sign-out')
})

test('a 403 signs the customer out', () => {
  assert.equal(decide(new ApiError('forbidden', 403)), 'sign-out')
})

test('a dropped connection keeps the session', () => {
  assert.equal(decide(new ApiError('اتصال به سرور برقرار نشد', 0)), 'keep')
})

test('a 502 during a deploy keeps the session', () => {
  assert.equal(decide(new ApiError('bad gateway', 502)), 'keep')
})

test('a 429 rate limit keeps the session', () => {
  assert.equal(decide(new ApiError('too many', 429)), 'keep')
})

test('an unexpected error type keeps the session', () => {
  // Fail safe: an error we do not understand is not proof of a bad token.
  assert.equal(decide(new TypeError('fetch is not a function')), 'keep')
})
