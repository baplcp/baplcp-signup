import assert from 'node:assert/strict'
import test from 'node:test'
import { buildExternalBrowserUrl, detectPushEnvironment, stripPushSetupParams, vapidKeyToBytes } from './pushSupport.js'

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1'
const ANDROID = 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36'

test('LINE in-app browser cannot subscribe on either platform', () => {
  assert.equal(detectPushEnvironment({ userAgent: `${IPHONE} Line/14.5.0`, hasPushApi: false }), 'line-ios')
  assert.equal(detectPushEnvironment({ userAgent: `${ANDROID} Line/14.5.0/IAB`, hasPushApi: true }), 'line-android')
})

test('iOS needs the home screen app before it can subscribe', () => {
  assert.equal(detectPushEnvironment({ userAgent: IPHONE, hasPushApi: false }), 'ios-needs-install')
  assert.equal(detectPushEnvironment({ userAgent: IPHONE, standalone: true, hasPushApi: true }), 'ready')
  // 加到主畫面但系統版本太舊（沒有 Push API）。
  assert.equal(detectPushEnvironment({ userAgent: IPHONE, standalone: true, hasPushApi: false }), 'unsupported')
  // iPadOS 會偽裝成 Mac。
  assert.equal(detectPushEnvironment({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', platform: 'MacIntel', maxTouchPoints: 5, hasPushApi: false }), 'ios-needs-install')
})

test('Android and desktop browsers subscribe directly when the Push API exists', () => {
  assert.equal(detectPushEnvironment({ userAgent: ANDROID, hasPushApi: true }), 'ready')
  assert.equal(detectPushEnvironment({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', platform: 'MacIntel', hasPushApi: true }), 'ready')
  assert.equal(detectPushEnvironment({ userAgent: ANDROID, hasPushApi: false }), 'unsupported')
})

test('decodes a base64url VAPID key', () => {
  assert.deepEqual([...vapidKeyToBytes('BAEC_-8')], [4, 1, 2, 255, 239])
})

test('external browser link keeps the route and drops login callback params', () => {
  const url = buildExternalBrowserUrl('https://example.com/baplcp-signup/?code=abc&state=xyz#/activities/3')
  assert.equal(url, 'https://example.com/baplcp-signup/?openExternalBrowser=1&pushSetup=1#/activities/3')
  assert.equal(stripPushSetupParams(url), 'https://example.com/baplcp-signup/#/activities/3')
})

test('only strips params when the push setup marker is present', () => {
  assert.equal(stripPushSetupParams('https://example.com/baplcp-signup/?openExternalBrowser=1#/'), null)
})
