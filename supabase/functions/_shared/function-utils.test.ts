import { assertEquals, assertRejects } from 'https://deno.land/std@0.168.0/testing/asserts.ts'
import { getAuthenticatedProfile, getLineProfile, readJsonBody, rejectUnauthorizedCron } from './function-utils.ts'
import { LOCAL_DEV_LOGIN, LOCAL_DEV_USER_ID } from './local-dev-project.ts'

Deno.test('local login accepts an existing test account only in the disposable project', async () => {
  const devUrl = 'https://jloqqjshyyfmwdmtbctg.supabase.co'
  const originalFetch = globalThis.fetch
  let member: { display_name: string; picture_url: null } | null = { display_name: 'Dev', picture_url: null }
  let lookups = 0
  globalThis.fetch = input => {
    const url = new URL(String(input))
    assertEquals(url.origin, devUrl)
    assertEquals(url.searchParams.get('user_id'), `eq.${LOCAL_DEV_USER_ID}`)
    lookups++
    return Promise.resolve(Response.json(member ? [member] : []))
  }

  try {
    await assertRejects(() => getAuthenticatedProfile(LOCAL_DEV_LOGIN, 'https://rkmxoqopptyuqhbeswqo.supabase.co', 'key'), Error, 'invalid_line_token')
    await assertRejects(() => getAuthenticatedProfile('local-dev:another-user', devUrl, 'key'), Error, 'invalid_line_token')
    assertEquals(lookups, 0)
    assertEquals(await getAuthenticatedProfile(LOCAL_DEV_LOGIN, devUrl, 'key'), { userId: LOCAL_DEV_USER_ID, displayName: 'Dev', pictureUrl: null })
    member = null
    await assertRejects(() => getAuthenticatedProfile(LOCAL_DEV_LOGIN, devUrl, 'key'), Error, 'invalid_line_profile')
  } finally {
    globalThis.fetch = originalFetch
  }
})

Deno.test('cron requests require POST and the configured secret', () => {
  const url = 'https://example.test'
  const post = (secret?: string) => new Request(url, { method: 'POST', headers: secret ? { 'x-cron-secret': secret } : {} })
  assertEquals(rejectUnauthorizedCron(new Request(url), 'abc')?.status, 405)
  assertEquals(rejectUnauthorizedCron(post(), '')?.status, 503)
  assertEquals(rejectUnauthorizedCron(post(), 'abc')?.status, 401)
  assertEquals(rejectUnauthorizedCron(post('abd'), 'abc')?.status, 401)
  assertEquals(rejectUnauthorizedCron(post('abc'), 'abc'), null)
})

Deno.test('JSON input limit applies to actual bytes and requires an object', async () => {
  const post = (body: string) => new Request('https://example.test', { method: 'POST', body })
  assertEquals(await readJsonBody(post('{"ok":true}')), { ok: true })
  await assertRejects(() => readJsonBody(post(JSON.stringify({ text: '羽'.repeat(24000) }))), Error, 'payload_too_large')
  await assertRejects(() => readJsonBody(post('[]')), Error, 'invalid_payload')
})

Deno.test('LINE profiles require an allowed channel, unexpired token and profile scope', async () => {
  const originalFetch = globalThis.fetch
  let claims = { client_id: 'trusted', expires_in: 10, scope: 'openid profile' }
  let profileCalls = 0
  globalThis.fetch = input => {
    if (String(input).startsWith('https://api.line.me/oauth2/v2.1/verify?')) return Promise.resolve(Response.json(claims))
    profileCalls++
    return Promise.resolve(Response.json({ userId: 'test-user', displayName: 'Player' }))
  }
  try {
    assertEquals(await getLineProfile('token', ['trusted']), { userId: 'test-user', displayName: 'Player', pictureUrl: null })
    await assertRejects(() => getLineProfile('token', ['other']), Error, 'invalid_line_token')
    claims = { ...claims, expires_in: 0 }
    await assertRejects(() => getLineProfile('token', ['trusted']), Error, 'invalid_line_token')
    claims = { ...claims, expires_in: 10, scope: 'openid' }
    await assertRejects(() => getLineProfile('token', ['trusted']), Error, 'invalid_line_token')
    assertEquals(profileCalls, 1)
  } finally {
    globalThis.fetch = originalFetch
  }
})
