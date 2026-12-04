import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'

import { corsHeaders, fetchLineProfile, jsonResponse, readJsonBody } from '../_shared/function-utils.ts'

serve(async req => {
  const origin = req.headers.get('origin') ?? ''

  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders(origin) })
  }

  if (req.method !== 'POST') {
    return new Response('Method Not Allowed', { status: 405, headers: corsHeaders(origin) })
  }

  try {
    const { code, codeVerifier, redirectUri } = await readJsonBody(req)
    if (typeof code !== 'string' || !code || code.length > 2048 || typeof redirectUri !== 'string' || !redirectUri || redirectUri.length > 2048) {
      return jsonResponse({ error: 'missing_params' }, 400, origin)
    }
    if (typeof codeVerifier !== 'string' || !/^[A-Za-z0-9._~-]{43,128}$/.test(codeVerifier)) {
      return jsonResponse({ error: 'invalid_code_verifier' }, 400, origin)
    }

    const channelId = Deno.env.get('LINE_CHANNEL_ID')
    const channelSecret = Deno.env.get('LINE_CHANNEL_SECRET')
    if (!channelId || !channelSecret) {
      return new Response(JSON.stringify({ error: 'server_misconfigured' }), {
        status: 500,
        headers: { 'Content-Type': 'application/json', ...corsHeaders(origin) },
      })
    }

    // Exchange authorization code for access token
    const tokenRes = await fetch('https://api.line.me/oauth2/v2.1/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        code_verifier: codeVerifier,
        redirect_uri: redirectUri,
        client_id: channelId,
        client_secret: channelSecret,
      }),
    })

    if (!tokenRes.ok) {
      return jsonResponse({ error: 'token_exchange_failed' }, 400, origin)
    }

    const tokenData = await tokenRes.json()
    const accessToken = tokenData.access_token

    const profile = await fetchLineProfile(accessToken).catch(() => null)
    if (!profile) return jsonResponse({ error: 'profile_fetch_failed' }, 400, origin)
    return jsonResponse({ ...profile, accessToken, expiresIn: tokenData.expires_in ?? null }, 200, origin)
  } catch (e) {
    if (e instanceof Error && e.message === 'payload_too_large') return jsonResponse({ error: e.message }, 413, origin)
    if (e instanceof SyntaxError || (e instanceof Error && e.message === 'invalid_payload')) return jsonResponse({ error: 'invalid_payload' }, 400, origin)
    return jsonResponse({ error: 'internal_error' }, 500, origin)
  }
})
