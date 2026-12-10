import { LINE_OAUTH_CLIENT_ID, LINE_OAUTH_REDIRECT_URI } from '~/config/env'

const TRANSACTION_KEY = 'line-oauth-transaction'
const TRANSACTION_TTL_MS = 10 * 60 * 1000

function safeGetStorageValue(storage, key) {
  try {
    return storage.getItem(key)
  } catch {
    return null
  }
}

function safeSetStorageValue(storage, key, value) {
  try {
    storage.setItem(key, value)
  } catch {
    // Ignore unavailable storage and fall back to the other storage backend.
  }
}

function safeRemoveStorageValue(storage, key) {
  try {
    storage.removeItem(key)
  } catch {
    // Ignore unavailable storage.
  }
}

function saveOAuthTransaction(state, verifier, redirectHash) {
  const transaction = JSON.stringify({ state, verifier, redirectHash, expiresAt: Date.now() + TRANSACTION_TTL_MS })
  clearOAuthTransaction()
  safeSetStorageValue(sessionStorage, TRANSACTION_KEY, transaction)
  safeSetStorageValue(localStorage, TRANSACTION_KEY, transaction)
}

function readOAuthTransaction() {
  try {
    const transaction = JSON.parse(safeGetStorageValue(sessionStorage, TRANSACTION_KEY) ?? safeGetStorageValue(localStorage, TRANSACTION_KEY) ?? 'null')
    if (transaction?.expiresAt > Date.now() && typeof transaction.state === 'string' && /^[a-f0-9]{64}$/.test(transaction.verifier)) {
      return transaction
    }
  } catch {
    // Invalid stored OAuth transaction is treated as missing.
  }

  return null
}

function clearOAuthTransaction() {
  safeRemoveStorageValue(sessionStorage, TRANSACTION_KEY)
  safeRemoveStorageValue(localStorage, TRANSACTION_KEY)
}

function createOAuthState() {
  const bytes = new Uint8Array(32)
  crypto.getRandomValues(bytes)
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
}

export async function startLineOAuth() {
  const state = createOAuthState()
  const verifier = createOAuthState()
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))
  const challenge = btoa(String.fromCharCode(...new Uint8Array(digest))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  saveOAuthTransaction(state, verifier, window.location.hash || '#/')

  const params = new URLSearchParams({
    response_type: 'code',
    client_id: LINE_OAUTH_CLIENT_ID,
    redirect_uri: LINE_OAUTH_REDIRECT_URI,
    state,
    scope: 'profile openid',
    code_challenge: challenge,
    code_challenge_method: 'S256',
  })
  window.location.href = `https://access.line.me/oauth2/v2.1/authorize?${params}`
}

export function hasLineOAuthCallback() {
  const params = new URLSearchParams(window.location.search)
  return params.has('code') || (params.has('error') && params.has('state'))
}

/**
 * 檢查 URL 是否帶有 LINE OAuth callback 參數（code + state）。
 * 驗證 state 並取出一次性登入資料。
 */
export function consumeOAuthCallback() {
  const params = new URLSearchParams(window.location.search)
  const code = params.get('code')
  const state = params.get('state')
  const transaction = readOAuthTransaction()
  clearOAuthTransaction()
  window.history.replaceState(null, '', window.location.pathname)
  if (!code || !state || state !== transaction?.state) return null
  return { code, codeVerifier: transaction.verifier, redirectHash: transaction.redirectHash ?? '#/' }
}

export { LINE_OAUTH_REDIRECT_URI }
