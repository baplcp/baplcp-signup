import { supabase } from '~/utils/supabase'

export async function syncMemberProfile({ userId, lineAccessToken, includeParticipationCount = false }) {
  if (!userId) return null

  if (!lineAccessToken) return null
  const { data, error } = await supabase.functions.invoke('member-profile', {
    body: { action: 'sync', includeParticipationCount },
    headers: { 'x-line-access-token': lineAccessToken },
  })
  if (error) throw error
  return {
    role: data?.role ?? 'member',
    gender: data?.gender ?? null,
    approvedAt: data?.approvedAt ?? null,
    isSeason: data?.isSeason ?? false,
    participationCount: data?.participationCount ?? null,
  }
}

export async function updateMemberGender({ userId, gender, lineAccessToken }) {
  if (!userId) return false

  if (!lineAccessToken) return false
  const { error } = await supabase.functions.invoke('member-profile', {
    body: { action: 'update-gender', gender },
    headers: { 'x-line-access-token': lineAccessToken },
  })
  return !error
}
