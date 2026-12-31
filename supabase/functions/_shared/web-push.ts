// Web Push（RFC 8291 aes128gcm 加密 + RFC 8292 VAPID）的最小實作，只用 Web Crypto。

// Web Crypto 與 fetch 只收 ArrayBuffer 為底的位元組陣列。
type Bytes = Uint8Array<ArrayBuffer>

export type PushSubscriptionKeys = { endpoint: string; p256dh: string; auth: string }
export type VapidConfig = { publicKey: string; privateKey: string; subject: string }
export type PushResult = { ok: boolean; gone: boolean; status: number }

// 訂閱端點由瀏覽器提供；只接受已知推播服務，避免 Function 被當成任意網址的請求工具。
const PUSH_SERVICE_HOSTS = [/^fcm\.googleapis\.com$/, /(^|\.)push\.apple\.com$/, /(^|\.)push\.services\.mozilla\.com$/, /(^|\.)notify\.windows\.com$/]

export function isAllowedPushEndpoint(endpoint: string): boolean {
  try {
    const url = new URL(endpoint)
    return url.protocol === 'https:' && !url.username && !url.password && PUSH_SERVICE_HOSTS.some(host => host.test(url.hostname))
  } catch {
    return false
  }
}

// 驗證瀏覽器送來的 PushSubscription；格式或端點不對就回傳 null。
export function parsePushSubscription(input: unknown): PushSubscriptionKeys | null {
  const value = input as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } } | null
  const endpoint = value?.endpoint
  const p256dh = value?.keys?.p256dh
  const auth = value?.keys?.auth
  if (typeof endpoint !== 'string' || typeof p256dh !== 'string' || typeof auth !== 'string') return null
  if (endpoint.length > 2048 || !isAllowedPushEndpoint(endpoint)) return null
  if (!/^[A-Za-z0-9_-]{1,200}$/.test(p256dh) || !/^[A-Za-z0-9_-]{1,64}$/.test(auth)) return null
  try {
    if (base64UrlDecode(p256dh).length !== 65 || base64UrlDecode(auth).length !== 16) return null
  } catch {
    return null
  }
  return { endpoint, p256dh, auth }
}

export function readVapidConfig(env: (name: string) => string | undefined): VapidConfig | null {
  const publicKey = env('VAPID_PUBLIC_KEY')
  const privateKey = env('VAPID_PRIVATE_KEY')
  if (!publicKey || !privateKey) return null
  return { publicKey, privateKey, subject: env('VAPID_SUBJECT') || 'https://baplcp.github.io/baplcp-signup/' }
}

export function base64UrlDecode(value: string): Bytes {
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/')
  const binary = atob(base64 + '='.repeat((4 - (base64.length % 4)) % 4))
  return Uint8Array.from(binary, char => char.charCodeAt(0))
}

export function base64UrlEncode(bytes: Bytes): string {
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')
}

function concat(...parts: Bytes[]): Bytes {
  const result = new Uint8Array(parts.reduce((length, part) => length + part.length, 0))
  let offset = 0
  for (const part of parts) {
    result.set(part, offset)
    offset += part.length
  }
  return result
}

const encoder = new TextEncoder()
const textBytes = (value: string): Bytes => new Uint8Array(encoder.encode(value))

async function hkdf(salt: Bytes, keyMaterial: Bytes, info: Bytes, length: number): Promise<Bytes> {
  const key = await crypto.subtle.importKey('raw', keyMaterial, 'HKDF', false, ['deriveBits'])
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, length * 8))
}

export async function encryptPushPayload(payload: Bytes, p256dh: string, auth: string): Promise<Bytes> {
  const clientPublic = base64UrlDecode(p256dh)
  const authSecret = base64UrlDecode(auth)
  if (clientPublic.length !== 65 || authSecret.length !== 16) throw new Error('invalid_push_subscription')

  const serverKeys = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair
  const serverPublic = new Uint8Array(await crypto.subtle.exportKey('raw', serverKeys.publicKey))
  const clientKey = await crypto.subtle.importKey('raw', clientPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, [])
  const sharedSecret = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: clientKey }, serverKeys.privateKey, 256))

  const keyMaterial = await hkdf(authSecret, sharedSecret, concat(textBytes('WebPush: info\0'), clientPublic, serverPublic), 32)
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const contentKey = await hkdf(salt, keyMaterial, textBytes('Content-Encoding: aes128gcm\0'), 16)
  const nonce = await hkdf(salt, keyMaterial, textBytes('Content-Encoding: nonce\0'), 12)

  const aesKey = await crypto.subtle.importKey('raw', contentKey, 'AES-GCM', false, ['encrypt'])
  // 0x02 標記這是最後一筆 record，後面不加 padding。
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, aesKey, concat(payload, new Uint8Array([2]))))
  // header：salt(16) + record size(4, big-endian 4096) + key 長度(1) + 伺服器公鑰(65)
  return concat(salt, new Uint8Array([0, 0, 16, 0, serverPublic.length]), serverPublic, ciphertext)
}

export async function createVapidAuthorization(endpoint: string, vapid: VapidConfig, now = Date.now()): Promise<string> {
  const publicKey = base64UrlDecode(vapid.publicKey)
  if (publicKey.length !== 65) throw new Error('invalid_vapid_key')
  const signingKey = await crypto.subtle.importKey(
    'jwk',
    { kty: 'EC', crv: 'P-256', d: vapid.privateKey, x: base64UrlEncode(publicKey.slice(1, 33)), y: base64UrlEncode(publicKey.slice(33, 65)) },
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign']
  )
  const encode = (value: unknown) => base64UrlEncode(textBytes(JSON.stringify(value)))
  const unsigned = `${encode({ typ: 'JWT', alg: 'ES256' })}.${encode({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 60 * 60, sub: vapid.subject })}`
  const signature = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, signingKey, textBytes(unsigned)))
  return `vapid t=${unsigned}.${base64UrlEncode(signature)}, k=${vapid.publicKey}`
}

export async function sendWebPush(subscription: PushSubscriptionKeys, payload: Record<string, unknown>, vapid: VapidConfig): Promise<PushResult> {
  if (!isAllowedPushEndpoint(subscription.endpoint)) return { ok: false, gone: true, status: 0 }
  const body = await encryptPushPayload(textBytes(JSON.stringify(payload)), subscription.p256dh, subscription.auth)
  const response = await fetch(subscription.endpoint, {
    method: 'POST',
    headers: {
      Authorization: await createVapidAuthorization(subscription.endpoint, vapid),
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
      TTL: '86400',
      Urgency: 'high',
    },
    body,
    redirect: 'error',
    signal: AbortSignal.timeout(8000),
  })
  // 404／410 代表使用者已移除或瀏覽器已作廢這筆訂閱。
  return { ok: response.ok, gone: response.status === 404 || response.status === 410, status: response.status }
}
