import { timingSafeEqual } from 'node:crypto'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { isLocalDevProject, LOCAL_DEV_LOGIN, LOCAL_DEV_USER_ID } from './local-dev-project.ts'

const ALLOWED_ORIGINS = ['https://baplcp.github.io', 'http://localhost:5173', 'http://127.0.0.1:5173', 'http://localhost:4173']
const CORS_PREFLIGHT_MAX_AGE_SECONDS = '86400'

export type LineProfile = {
  userId: string
  displayName: string
  pictureUrl?: string | null
}

export async function getAuthenticatedProfile(token: string, supabaseUrl: string, serviceRoleKey: string): Promise<LineProfile> {
  if (!token.startsWith('local-dev:')) return getLineProfile(token)
  if (token !== LOCAL_DEV_LOGIN || !isLocalDevProject(supabaseUrl)) throw new Error('invalid_line_token')
  const { data, error } = await createClient(supabaseUrl, serviceRoleKey)
    .from('members').select('display_name, picture_url').eq('user_id', LOCAL_DEV_USER_ID).maybeSingle()
  if (error) throw error
  if (!data) throw new Error('invalid_line_profile')
  return { userId: LOCAL_DEV_USER_ID, displayName: data.display_name || 'Dev User', pictureUrl: data.picture_url }
}

export function corsHeaders(origin: string) {
  const allowed = ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0]
  return {
    'Access-Control-Allow-Origin': allowed,
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, x-client-info, apikey, x-line-access-token',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Max-Age': CORS_PREFLIGHT_MAX_AGE_SECONDS,
  }
}

export function jsonResponse(body: Record<string, unknown>, status: number, origin: string) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...corsHeaders(origin) },
  })
}

export function normalizeId(value: unknown): string | number | null {
  if (typeof value === 'number' && Number.isSafeInteger(value) && value > 0) return value
  if (typeof value === 'string' && /^[0-9a-z-]{1,80}$/i.test(value)) return value
  return null
}

function configuredLineChannels(): string[] {
  const channelId = Deno.env.get('LINE_CHANNEL_ID')
  if (!channelId) throw new Error('server_misconfigured')
  const liffChannelId = Deno.env.get('LINE_LIFF_CHANNEL_ID')
  return liffChannelId ? [channelId, liffChannelId] : [channelId]
}

export async function getLineProfile(accessToken: string, allowedChannels = configuredLineChannels()): Promise<LineProfile> {
  const params = new URLSearchParams({ access_token: accessToken })
  const token = await fetch(`https://api.line.me/oauth2/v2.1/verify?${params}`, { redirect: 'error', signal: AbortSignal.timeout(5000) })
    .then(response => response.ok ? response.json() : null)
    .catch(() => null)
  if (!token) throw new Error('invalid_line_token')
  if (!allowedChannels.includes(token.client_id) || !Number.isFinite(token.expires_in) || token.expires_in <= 0 || typeof token.scope !== 'string' || !token.scope.split(/\s+/).includes('profile')) {
    throw new Error('invalid_line_token')
  }
  return fetchLineProfile(accessToken)
}

export async function fetchLineProfile(accessToken: string): Promise<LineProfile> {
  const profileRes = await fetch('https://api.line.me/v2/profile', {
    headers: { Authorization: `Bearer ${accessToken}` },
  })
  if (!profileRes.ok) throw new Error('invalid_line_token')
  const profile = await profileRes.json()
  if (!profile?.userId || !profile?.displayName) throw new Error('invalid_line_profile')
  return {
    userId: profile.userId,
    displayName: profile.displayName,
    pictureUrl: profile.pictureUrl ?? null,
  }
}

export async function readJsonBody(req: Request): Promise<Record<string, unknown>> {
  const maxBytes = 64 * 1024
  if (Number(req.headers.get('content-length')) > maxBytes) throw new Error('payload_too_large')
  if (!req.body) throw new Error('invalid_payload')
  const reader = req.body.getReader()
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let bytes = 0
  let body = ''
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      bytes += value.byteLength
      if (bytes > maxBytes) {
        await reader.cancel()
        throw new Error('payload_too_large')
      }
      body += decoder.decode(value, { stream: true })
    }
    let data: unknown
    try {
      data = JSON.parse(body + decoder.decode())
    } catch {
      throw new Error('invalid_payload')
    }
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('invalid_payload')
    return data as Record<string, unknown>
  } finally {
    reader.releaseLock()
  }
}

export function rejectUnauthorizedCron(req: Request, secret = Deno.env.get('CRON_SECRET')): Response | null {
  if (req.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'POST' } })
  if (!secret?.trim()) return new Response(null, { status: 503 })
  const provided = req.headers.get('x-cron-secret') ?? ''
  const encoder = new TextEncoder()
  const expectedBytes = encoder.encode(secret)
  const providedBytes = encoder.encode(provided)
  if (expectedBytes.length !== providedBytes.length || !timingSafeEqual(expectedBytes, providedBytes)) {
    return new Response(null, { status: 401 })
  }
  return null
}

export async function isOrganizer(supabase: any, userId: string): Promise<boolean> {
  const { data, error } = await supabase.from('members').select('role').eq('user_id', userId).maybeSingle()
  if (error) throw error
  return data?.role === 'organizer'
}

export async function requireOrganizer(supabase: any, userId: string) {
  if (!(await isOrganizer(supabase, userId))) throw new Error('forbidden')
}
