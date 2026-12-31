import { isOrganizer, requireOrganizer, type LineProfile } from '../_shared/function-utils.ts'
import { MAX_REGISTRATION_GUEST_INPUT, parseSaveRegistrationInput, parseSeasonLeaveInput } from '../_shared/input-validation.ts'
import { fetchActivityDateId } from '../_shared/normalized-collection-data.ts'
import { cancelSeasonRegistration, directSeasonRegister, updateSeasonLeave, type RegistrationCommandContext, type RegistrationCommandResult } from './registrationCommands.ts'
import { saveRegistrationAction, syncRegistrationMember } from './registrationRepository.ts'
import { fetchLeaveSessionPage, hasActivePickupSelf } from './leaveNotification.ts'
import type { RegistrationDatabaseClient } from './database.types.ts'

export type RegistrationActionContext = Omit<RegistrationCommandContext, 'memberId' | 'isAdmin'> & {
  profile: LineProfile
}

export type RegistrationActionResult = {
  body: Record<string, unknown>
  status: number
}

function toActionResult(result: RegistrationCommandResult): RegistrationActionResult {
  return 'error' in result ? { body: { error: result.error }, status: result.status } : { body: result, status: 200 }
}

async function updateActivityAcEnabled(supabase: RegistrationDatabaseClient, profile: LineProfile, activityId: string | number, enabled: boolean) {
  const result = supabase.rpc('set_activity_ac_enabled_v1', { p_activity_id: activityId, p_organizer_user_id: profile.userId, p_enabled: enabled })
  const { error } = await result
  if (error) throw error
}

export async function handleRegistrationAction(context: RegistrationActionContext, action: unknown, body: Record<string, unknown>): Promise<RegistrationActionResult> {
  const { supabase, profile, activityId } = context

  if (action === 'save-registration') {
    // The RPC owns the member/role lookup and all attendance mutations in one transaction.
    // A pickup cancellation also reads the prior self registration to avoid duplicate notices.
    const input = parseSaveRegistrationInput(body)
    let pickupLeaveDateId: number | null = null
    let hadPickupSelf = false
    let beforePage: unknown
    if (input.activityDate && input.selfCount === 0) {
      try {
        pickupLeaveDateId = await fetchActivityDateId(supabase, activityId, input.activityDate)
        if (pickupLeaveDateId !== null) {
          beforePage = await fetchLeaveSessionPage(supabase, activityId, pickupLeaveDateId, input.activityDate)
          hadPickupSelf = hasActivePickupSelf(beforePage, profile.userId)
        }
      } catch (error) {
        console.error('Pickup leave notification lookup failed', error)
      }
    }
    await saveRegistrationAction(supabase, {
      profile,
      activityId,
      activityDate: input.activityDate,
      selfCount: input.selfCount,
      guestCount: input.guestCount,
      guests: input.guests.slice(0, input.guestCount),
      submitTime: context.submitTime,
    })
    if (hadPickupSelf && pickupLeaveDateId !== null && input.activityDate) {
      await context.notifyLeave?.({ kind: 'pickup', activityDateId: pickupLeaveDateId, activityDate: input.activityDate, before: beforePage })
    }
    return { body: { ok: true }, status: 200 }
  }

  if (action === 'season-leave') {
    const isAdmin = await isOrganizer(supabase, profile.userId)
    const input = parseSeasonLeaveInput(body, isAdmin ? MAX_REGISTRATION_GUEST_INPUT : 2)
    const memberId = await syncRegistrationMember(supabase, profile)
    return toActionResult(await updateSeasonLeave({ ...context, memberId, isAdmin }, input))
  }

  if (action === 'direct-season-register') {
    const memberId = await syncRegistrationMember(supabase, profile)
    return toActionResult(await directSeasonRegister({ ...context, memberId }, body))
  }

  if (action === 'season-cancel') {
    const memberId = await syncRegistrationMember(supabase, profile)
    return toActionResult(await cancelSeasonRegistration({ ...context, memberId }, body))
  }

  if (action === 'admin-set-payment' || action === 'admin-remove-member') {
    await requireOrganizer(supabase, profile.userId)
    const { activityDate, memberType, field, paid } = body
    const remove = action === 'admin-remove-member'
    if (memberType !== 'self' && memberType !== 'guest' && memberType !== 'season_self') {
      return { body: { error: 'invalid_member_type' }, status: 400 }
    }
    if (!remove && ((field !== 'paid_court' && field !== 'paid_ac') || typeof paid !== 'boolean')) {
      return { body: { error: 'invalid_payment' }, status: 400 }
    }
    const targetId = memberType === 'guest' ? body.guestId : body.registrationId
    if (typeof targetId !== 'string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(targetId)) {
      return { body: { error: 'invalid_target_id' }, status: 400 }
    }
    const table = memberType === 'guest' ? 'registration_guests' : 'registrations'
    const patch = remove ? { cancelled_at: context.submitTime } : { [field as 'paid_court' | 'paid_ac']: paid as boolean }
    let query = supabase.from(table).update(patch).eq('id', targetId).eq('season_id', activityId).is('cancelled_at', null)
    if (memberType === 'season_self') {
      query = query.is('activity_date_id', null)
    } else {
      if (typeof activityDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(activityDate)) {
        return { body: { error: 'invalid_activity_date' }, status: 400 }
      }
      const dateId = await fetchActivityDateId(supabase, activityId, activityDate)
      if (dateId === null) return { body: { error: 'activity_date_not_found' }, status: 404 }
      query = query.eq('activity_date_id', dateId)
    }
    // An explicit state is retry-safe. Concurrent writes use database commit order.
    const { data, error } = await query.select('id').maybeSingle()
    if (error) throw error
    if (!data) return { body: { error: 'participant_not_found' }, status: 404 }

    return { body: { ok: true }, status: 200 }
  }

  if (action === 'admin-update-ac') {
    const enabled = body?.enabled
    if (typeof enabled !== 'boolean') {
      await requireOrganizer(supabase, profile.userId)
      return { body: { error: 'invalid_enabled' }, status: 400 }
    }
    await updateActivityAcEnabled(supabase, profile, activityId, enabled)
    return { body: { ok: true }, status: 200 }
  }

  return { body: { error: 'unknown_action' }, status: 400 }
}
