import assert from 'node:assert/strict'
import test from 'node:test'
import { base64UrlDecode, base64UrlEncode, createVapidAuthorization, encryptPushPayload, isAllowedPushEndpoint, parsePushSubscription, readVapidConfig, sendWebPush } from './web-push.ts'

const encoder = new TextEncoder()
const decoder = new TextDecoder()

async function hkdf(salt, keyMaterial, info, length) {
  const key = await crypto.subtle.importKey('raw', keyMaterial, 'HKDF', false, ['deriveBits'])
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, length * 8))
}

async function browserSubscription() {
  const keys = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])
  const publicKey = new Uint8Array(await crypto.subtle.exportKey('raw', keys.publicKey))
  const auth = crypto.getRandomValues(new Uint8Array(16))
  return { keys, publicKey, auth, p256dh: base64UrlEncode(publicKey), authText: base64UrlEncode(auth) }
}

// 依 RFC 8291 用瀏覽器端的私鑰解回來，確認推播服務另一端讀得到內容。
async function decryptAsBrowser(body, subscription) {
  const salt = body.slice(0, 16)
  const keyLength = body[20]
  const serverPublic = body.slice(21, 21 + keyLength)
  const ciphertext = body.slice(21 + keyLength)
  const serverKey = await crypto.subtle.importKey('raw', serverPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, [])
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: serverKey }, subscription.keys.privateKey, 256))
  const info = new Uint8Array([...encoder.encode('WebPush: info\0'), ...subscription.publicKey, ...serverPublic])
  const keyMaterial = await hkdf(subscription.auth, shared, info, 32)
  const contentKey = await hkdf(salt, keyMaterial, encoder.encode('Content-Encoding: aes128gcm\0'), 16)
  const nonce = await hkdf(salt, keyMaterial, encoder.encode('Content-Encoding: nonce\0'), 12)
  const aesKey = await crypto.subtle.importKey('raw', contentKey, 'AES-GCM', false, ['decrypt'])
  const plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce }, aesKey, ciphertext))
  assert.equal(plain.at(-1), 2)
  return decoder.decode(plain.slice(0, -1))
}

async function vapidKeys() {
  const keys = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])
  const jwk = await crypto.subtle.exportKey('jwk', keys.privateKey)
  const publicKey = base64UrlEncode(new Uint8Array(await crypto.subtle.exportKey('raw', keys.publicKey)))
  return { keys, config: { publicKey, privateKey: jwk.d, subject: 'https://example.test/' } }
}

test('only known push services are accepted as endpoints', () => {
  assert.equal(isAllowedPushEndpoint('https://fcm.googleapis.com/fcm/send/abc'), true)
  assert.equal(isAllowedPushEndpoint('https://web.push.apple.com/abc'), true)
  assert.equal(isAllowedPushEndpoint('https://updates.push.services.mozilla.com/wpush/v2/abc'), true)
  assert.equal(isAllowedPushEndpoint('http://fcm.googleapis.com/fcm/send/abc'), false)
  assert.equal(isAllowedPushEndpoint('https://fcm.googleapis.com.evil.test/abc'), false)
  assert.equal(isAllowedPushEndpoint('https://evilpush.apple.com.test/abc'), false)
  assert.equal(isAllowedPushEndpoint('https://127.0.0.1/abc'), false)
  assert.equal(isAllowedPushEndpoint('not a url'), false)
})

test('an encrypted payload can be read back with the browser keys', async () => {
  const subscription = await browserSubscription()
  const body = await encryptPushPayload(encoder.encode('{"title":"遞補成功"}'), subscription.p256dh, subscription.authText)
  assert.deepEqual([...body.slice(16, 21)], [0, 0, 16, 0, 65])
  assert.equal(await decryptAsBrowser(body, subscription), '{"title":"遞補成功"}')
  await assert.rejects(encryptPushPayload(encoder.encode('x'), 'AAAA', subscription.authText), /invalid_push_subscription/)
})

test('the VAPID header is a JWT the public key verifies for the push service origin', async () => {
  const { keys, config } = await vapidKeys()
  const header = await createVapidAuthorization('https://fcm.googleapis.com/fcm/send/abc', config, Date.UTC(2026, 11, 31))
  const [, token, key] = header.match(/^vapid t=([^,]+), k=(.+)$/)
  assert.equal(key, config.publicKey)
  const [head, claims, signature] = token.split('.')
  assert.deepEqual(JSON.parse(decoder.decode(base64UrlDecode(head))), { typ: 'JWT', alg: 'ES256' })
  assert.deepEqual(JSON.parse(decoder.decode(base64UrlDecode(claims))), { aud: 'https://fcm.googleapis.com', exp: Date.UTC(2026, 11, 31) / 1000 + 43200, sub: 'https://example.test/' })
  assert.equal(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, keys.publicKey, base64UrlDecode(signature), encoder.encode(`${head}.${claims}`)), true)
})

test('sends the encrypted body and reports expired subscriptions', async () => {
  const subscription = await browserSubscription()
  const { config } = await vapidKeys()
  const originalFetch = globalThis.fetch
  const requests = []
  let status = 201
  globalThis.fetch = async (url, options) => {
    requests.push({ url, options })
    return { ok: status >= 200 && status < 300, status }
  }

  try {
    const target = { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', p256dh: subscription.p256dh, auth: subscription.authText }
    assert.deepEqual(await sendWebPush(target, { title: '遞補成功' }, config), { ok: true, gone: false, status: 201 })
    assert.equal(requests[0].url, target.endpoint)
    assert.equal(requests[0].options.headers['Content-Encoding'], 'aes128gcm')
    assert.match(requests[0].options.headers.Authorization, /^vapid t=/)
    assert.equal(await decryptAsBrowser(requests[0].options.body, subscription), '{"title":"遞補成功"}')

    status = 410
    assert.deepEqual(await sendWebPush(target, { title: 'x' }, config), { ok: false, gone: true, status: 410 })
    // 不在允許清單的端點不會發出任何請求。
    assert.deepEqual(await sendWebPush({ ...target, endpoint: 'https://evil.test/x' }, { title: 'x' }, config), { ok: false, gone: true, status: 0 })
    assert.equal(requests.length, 2)
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('validates a browser subscription before it is stored', async () => {
  const subscription = await browserSubscription()
  const input = { endpoint: 'https://web.push.apple.com/abc', keys: { p256dh: subscription.p256dh, auth: subscription.authText } }
  assert.deepEqual(parsePushSubscription(input), { endpoint: input.endpoint, p256dh: subscription.p256dh, auth: subscription.authText })
  assert.equal(parsePushSubscription({ ...input, endpoint: 'https://evil.test/abc' }), null)
  assert.equal(parsePushSubscription({ ...input, keys: { p256dh: 'AAAA', auth: subscription.authText } }), null)
  assert.equal(parsePushSubscription({ ...input, keys: { p256dh: subscription.p256dh, auth: 'not base64!' } }), null)
  assert.equal(parsePushSubscription(null), null)
})

test('VAPID config needs both keys', () => {
  assert.equal(
    readVapidConfig(() => undefined),
    null
  )
  assert.equal(
    readVapidConfig(name => (name === 'VAPID_PUBLIC_KEY' ? 'pub' : undefined)),
    null
  )
  const values = { VAPID_PUBLIC_KEY: 'pub', VAPID_PRIVATE_KEY: 'priv' }
  assert.deepEqual(
    readVapidConfig(name => values[name]),
    { publicKey: 'pub', privateKey: 'priv', subject: 'https://baplcp.github.io/baplcp-signup/' }
  )
})
