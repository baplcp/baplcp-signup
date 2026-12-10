import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { getTaiwanDateAndHour } from '../_shared/taiwan-date.ts'
import { corsHeaders, getAuthenticatedProfile, isOrganizer, jsonResponse, normalizeId, readJsonBody, requireOrganizer } from '../_shared/function-utils.ts'

const PARTICIPATION_COUNT_START_DATE = '2026-07-03'

serve(async req => {
  const origin = req.headers.get('origin') ?? ''

  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders(origin) })
  }

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'method_not_allowed' }, 405, origin)
  }

  try {
    const body = await readJsonBody(req)
    const action = body?.action
    const lineAccessToken = req.headers.get('x-line-access-token')
    if (!lineAccessToken) return jsonResponse({ error: 'missing_line_token' }, 401, origin)

    const supabaseUrl = Deno.env.get('SUPABASE_URL')
    const supabaseKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
    if (!supabaseUrl || !supabaseKey) return jsonResponse({ error: 'server_misconfigured' }, 500, origin)

    const profile = await getAuthenticatedProfile(lineAccessToken, supabaseUrl, supabaseKey)
    const supabase = createClient(supabaseUrl, supabaseKey)

    if (action === 'my-registration-sources') {
      const { data, error } = await supabase.rpc('get_my_registration_sources', { p_user_id: profile.userId })
      if (error) throw error
      return jsonResponse(data, 200, origin)
    }

    if (action === 'registration-roster') {
      const activityId = body.activityId == null ? null : normalizeId(body.activityId)
      const dateId = body.activityDateId == null ? null : normalizeId(body.activityDateId)
      if ((body.activityId != null && !activityId) || (body.activityDateId != null && !dateId)) {
        return jsonResponse({ error: 'invalid_activity_id' }, 400, origin)
      }
      const params = { p_activity_id: activityId, p_activity_date_id: dateId }
      const organizer = await isOrganizer(supabase, profile.userId)
      if (body.organizerOnly === true && !organizer) return jsonResponse({ error: 'forbidden' }, 403, origin)
      const { data, error } = organizer
        ? await supabase.rpc('get_activity_page', params)
        : await supabase.rpc('get_registration_roster', { ...params, p_season_page: body.seasonPage === true, p_viewer: profile.userId })
      if (error) throw error
      return jsonResponse({ page: data }, 200, origin)
    }

    if (action === 'list-members' || action === 'approve-member') {
      await requireOrganizer(supabase, profile.userId)
      if (action === 'list-members') {
        const members = []
        const pageSize = 500
        for (let offset = 0; ; offset += pageSize) {
          const { data, error } = await supabase
            .from('members')
            .select('id, display_name, picture_url, gender, role, approved_at, created_at')
            .order('created_at', { ascending: false })
            .order('id', { ascending: false })
            .range(offset, offset + pageSize - 1)
          if (error) throw error
          members.push(...(data ?? []))
          if (!data || data.length < pageSize) break
        }
        return jsonResponse({ members }, 200, origin)
      }

      const memberId = body?.memberId
      if (typeof memberId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(memberId)) {
        return jsonResponse({ error: 'invalid_approval' }, 400, origin)
      }
      const { data: target, error: targetError } = await supabase.from('members').select('id, role, gender, user_id').eq('id', memberId).maybeSingle()
      if (targetError) throw targetError
      if (!target) return jsonResponse({ error: 'member_not_found' }, 404, origin)
      if (target.role !== 'member' || target.user_id === profile.userId) return jsonResponse({ error: 'forbidden' }, 403, origin)
      if (!['male', 'female'].includes(target.gender)) return jsonResponse({ error: 'gender_required' }, 400, origin)
      const { data, error } = await supabase.from('members').update({ approved_at: new Date().toISOString() }).eq('id', memberId).is('approved_at', null).select('approved_at').maybeSingle()
      if (error) throw error
      if (!data) return jsonResponse({ error: 'already_approved' }, 409, origin)
      return jsonResponse({ approvedAt: data.approved_at }, 200, origin)
    }

    if (action === 'count-past-participations') {
      const { data, error } = await supabase.rpc('count_past_participations', {
        p_user_id: profile.userId,
        p_start_date: PARTICIPATION_COUNT_START_DATE,
        p_end_date: getTaiwanDateAndHour().date,
      })
      if (error) throw error
      return jsonResponse({ count: Number(data ?? 0) }, 200, origin)
    }

    if (action === 'sync') {
      const countPromise =
        body?.includeParticipationCount === true
          ? Promise.resolve(supabase.rpc('count_past_participations', {
                p_user_id: profile.userId,
                p_start_date: PARTICIPATION_COUNT_START_DATE,
                p_end_date: getTaiwanDateAndHour().date,
              }))
              .then(({ data, error }) => {
                if (error) {
                  console.warn('participation count unavailable', error)
                  return null
                }
                return Number(data ?? 0)
              })
              .catch(error => {
                console.warn('participation count unavailable', error)
                return null
              })
          : Promise.resolve(null)

      const { data, error } = await supabase.from('members').select('id, role, gender, approved_at, display_name, picture_url').eq('user_id', profile.userId).maybeSingle()
      if (error) throw error

      const role = data?.role ?? 'member'
      const gender = data?.gender ?? null
      let isSeason = false

      if (data && (data.display_name !== profile.displayName || data.picture_url !== profile.pictureUrl)) {
        const { error: profileError } = await supabase.from('members').update({ display_name: profile.displayName, picture_url: profile.pictureUrl }).eq('user_id', profile.userId)
        if (profileError) throw profileError
      }

      if (data) {
        const { data: seasonRegistration, error: registrationError } = await supabase
          .from('registrations')
          .select('id')
          .eq('member_id', data.id)
          .is('activity_date_id', null)
          .is('cancelled_at', null)
          .limit(1)
          .maybeSingle()
        if (registrationError) throw registrationError
        isSeason = !!seasonRegistration
      }

      const participationCount = await countPromise
      return jsonResponse({ role, gender, approvedAt: data?.approved_at ?? null, isSeason, participationCount }, 200, origin)
    }

    if (action === 'update-gender') {
      const value = body?.gender
      if (value !== 'male' && value !== 'female') return jsonResponse({ error: 'invalid_gender' }, 400, origin)
      const { data: existing, error: lookupError } = await supabase.from('members').select('id').eq('user_id', profile.userId).maybeSingle()
      if (lookupError) throw lookupError
      if (existing) {
        const { error } = await supabase.from('members').update({ gender: value }).eq('id', existing.id)
        if (error) throw error
      } else {
        const { error } = await supabase.from('members').insert({
          user_id: profile.userId,
          display_name: profile.displayName,
          picture_url: profile.pictureUrl,
          role: 'member',
          gender: value,
        })
        if (error) {
          if (error.code !== '23505') throw error
          const { error: updateError } = await supabase.from('members').update({ gender: value }).eq('user_id', profile.userId)
          if (updateError) throw updateError
        }
      }
      return jsonResponse({ gender: value }, 200, origin)
    }

    return jsonResponse({ error: 'unknown_action' }, 400, origin)
  } catch (e) {
    const message = e instanceof Error ? e.message : 'internal_error'
    if (message === 'payload_too_large') return jsonResponse({ error: message }, 413, origin)
    if (message === 'server_misconfigured') return jsonResponse({ error: message }, 500, origin)
    const status = ['invalid_line_token', 'invalid_line_profile'].includes(message) ? 401 : message === 'forbidden' ? 403 : 400
    console.error('member-profile error', message)
    return jsonResponse({ error: message }, status, origin)
  }
})
