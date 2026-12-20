import { assertEquals, assertRejects } from 'https://deno.land/std@0.168.0/testing/asserts.ts'
import { handleRegistrationAction, type RegistrationActionContext } from './actionHandlers.ts'

const targetId = '00000000-0000-0000-0000-000000000001'

function setup(role = 'organizer') {
  const row: Record<string, unknown> = { id: targetId, season_id: 10, activity_date_id: 100, cancelled_at: null, paid_court: false }
  const supabase = {
    from(table: string) {
      const target = table === 'members' ? { role, user_id: 'line-test' }
        : table === 'activity_dates' ? { id: 100, season_id: 10, activity_date: '2099-01-01' } : row
      const filters = new Map<string, unknown>()
      let patch: Record<string, unknown> | undefined
      return {
        select() { return this },
        update(value: Record<string, unknown>) { patch = value; return this },
        eq(column: string, value: unknown) { filters.set(column, value); return this },
        is(column: string, value: unknown) { return this.eq(column, value) },
        maybeSingle() {
          const matching = [...filters].every(([column, value]) => (target as Record<string, unknown>)[column] === value)
          if (matching && patch) Object.assign(target, patch)
          return Promise.resolve({ data: matching ? target : null, error: null })
        },
      }
    },
  }
  const context: RegistrationActionContext = {
    supabase: supabase as unknown as RegistrationActionContext['supabase'],
    activityId: 10,
    now: new Date(),
    submitTime: new Date().toISOString(),
    profile: { userId: 'line-test', displayName: 'Test' },
  }
  const input = { memberType: 'self', registrationId: targetId, activityDate: '2099-01-01', field: 'paid_court', paid: true }
  return { row, context, input }
}

Deno.test('payment retries set the same state and a later explicit write can replace it', async () => {
  const { row, context, input } = setup()
  for (let i = 0; i < 2; i++) {
    const result = await handleRegistrationAction(context, 'admin-set-payment', input)
    assertEquals(result.status, 200)
    assertEquals(row.paid_court, true)
  }
  await handleRegistrationAction(context, 'admin-set-payment', { ...input, paid: false })
  assertEquals(row.paid_court, false)
})

Deno.test('management rejects a mismatched session, season, participant type or role', async () => {
  const { row, context, input } = setup()
  assertEquals((await handleRegistrationAction(context, 'admin-set-payment', { ...input, memberType: 'season_self' })).status, 404)
  assertEquals((await handleRegistrationAction(context, 'admin-remove-member', { ...input, activityDate: '2099-01-02' })).status, 404)
  assertEquals((await handleRegistrationAction({ ...context, activityId: 9 }, 'admin-remove-member', input)).status, 404)
  assertEquals(row.cancelled_at, null)
  assertEquals(row.paid_court, false)

  const member = setup('member')
  await assertRejects(() => handleRegistrationAction(member.context, 'admin-set-payment', member.input), Error, 'forbidden')
})

Deno.test('a season registration can be removed only as a season participant', async () => {
  const { row, context, input } = setup()
  row.activity_date_id = null
  assertEquals((await handleRegistrationAction(context, 'admin-remove-member', input)).status, 404)
  assertEquals(row.cancelled_at, null)
  const result = await handleRegistrationAction(context, 'admin-remove-member', { memberType: 'season_self', registrationId: targetId })
  assertEquals(result.status, 200)
  assertEquals(row.cancelled_at, context.submitTime)
})
