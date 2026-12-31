import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2'

type ActivityId = number | string
type Guest = { id?: string; name: string; gender: string }
type Table<Row extends Record<string, unknown>, Update = Partial<Row>> = {
  Row: Row
  Insert: Partial<Row>
  Update: Update
  Relationships: []
}
type Rpc<Args, Returns> = { Args: Args; Returns: Returns }

// Edge Function projection of the registration schema. Keep the queryable
// columns and RPC signatures aligned with supabase/migrations.
export type RegistrationDatabase = {
  public: {
    Views: Record<never, never>
    Tables: {
      members: Table<{ id: string; user_id: string; approved_at: string | null; role: string; display_name: string; picture_url: string | null }>
      registrations: Table<{
        id: string
        season_id: number
        activity_date_id: number | null
        member_id: string
        cancelled_at: string | null
        created_at: string
        paid_court: boolean
        paid_ac: boolean
        season_plan: string | null
      }>
      registration_guests: Table<{
        id: string
        season_id: number
        activity_date_id: number
        invited_by: string
        display_name: string | null
        gender: string | null
        created_at: string
        cancelled_at: string | null
        paid_court: boolean
        paid_ac: boolean
      }>
      activity_dates: Table<{ id: number; season_id: number; activity_date: string }>
      push_subscriptions: Table<{ id: string; member_id: string; endpoint: string; p256dh: string; auth: string; created_at: string }>
    }
    Functions: {
      save_registration_action_v1: Rpc<{
        p_user_id: string
        p_display_name: string
        p_picture_url: string | null
        p_activity_id: ActivityId
        p_activity_date: string | null
        p_self_count: number
        p_guest_count: number
        p_guests: Guest[]
        p_submit_time: string
      }, undefined>
      save_season_leave_action_v1: Rpc<{
        p_season_id: ActivityId
        p_activity_date_id: number
        p_member_id: string
        p_registration_id: string
        p_on_leave: boolean
        p_guests: Guest[]
      }, boolean>
      cancel_season_registration_action_v1: Rpc<{ p_season_id: ActivityId; p_member_id: string; p_plan: string | null }, undefined>
      set_activity_ac_enabled_v1: Rpc<{ p_activity_id: ActivityId; p_organizer_user_id: string; p_enabled: boolean }, undefined>
    }
  }
}

export type RegistrationDatabaseClient = SupabaseClient<RegistrationDatabase>
