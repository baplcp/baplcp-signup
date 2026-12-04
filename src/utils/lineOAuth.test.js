import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { test } from 'node:test'

const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === '~/config/env') {
      return nextResolve('data:text/javascript,export const LINE_OAUTH_CLIENT_ID="test";export const LINE_OAUTH_REDIRECT_URI="https://example.test/";', context)
    }
    return nextResolve(specifier, context)
  },
})
const { startLineOAuth, consumeOAuthCallback } = await import('./lineOAuth.js')
hooks.deregister()

function setup(t) {
  function storage() {
    const values = new Map()
    return {
      getItem: key => values.get(key) ?? null,
      setItem: (key, value) => values.set(key, value),
      removeItem: key => values.delete(key),
    }
  }
  const location = { hash: '#/activities/12', pathname: '/', search: '' }
  const window = { location, history: { replaceState: () => { location.search = '' } } }
  for (const [key, value] of Object.entries({ window, sessionStorage: storage(), localStorage: storage() })) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { value, configurable: true })
    t.after(() => previous ? Object.defineProperty(globalThis, key, previous) : Reflect.deleteProperty(globalThis, key))
  }
  return location
}

test('LINE OAuth uses S256 and consumes the verifier once', async t => {
  const location = setup(t)
  await startLineOAuth()
  const url = new URL(location.href)
  const callback = `?code=authorization-code&state=${url.searchParams.get('state')}`
  location.search = callback

  const result = consumeOAuthCallback()
  assert.equal(result.code, 'authorization-code')
  assert.equal(result.redirectHash, '#/activities/12')
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(result.codeVerifier))
  assert.equal(url.searchParams.get('code_challenge_method'), 'S256')
  assert.equal(url.searchParams.get('code_challenge'), Buffer.from(digest).toString('base64url'))

  location.search = callback
  assert.equal(consumeOAuthCallback(), null)
})

test('both OAuth storage paths enforce expiry', async t => {
  const location = setup(t)
  for (const fallbackOnly of [false, true]) {
    await startLineOAuth()
    const state = new URL(location.href).searchParams.get('state')
    const key = 'line-oauth-transaction'
    for (const storage of [sessionStorage, localStorage]) {
      const transaction = JSON.parse(storage.getItem(key))
      storage.setItem(key, JSON.stringify({ ...transaction, expiresAt: Date.now() - 1 }))
    }
    if (fallbackOnly) sessionStorage.removeItem(key)
    location.search = `?code=authorization-code&state=${state}`
    assert.equal(consumeOAuthCallback(), null)
    assert.equal(localStorage.getItem(key), null)
    assert.equal(sessionStorage.getItem(key), null)
  }
})
