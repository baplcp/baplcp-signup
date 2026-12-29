import { supabase } from '~/utils/supabase'

export async function syncMemberProfile({ userId, lineAccessToken, includeParticipationCount = false }) {
  if (!userId) return null

  if (!lineAccessToken) return null
  const { data, error } = await supabase.functions.invoke('member-profile', {
    body: { action: 'sync', includeParticipationCount },
    headers: { 'x-line-access-token': lineAccessToken },
  })
  if (error) {
    // 401 代表 LINE 憑證已失效，呼叫端需重新登入而不是用同一個憑證重試。
    if (error.context?.status === 401) error.isAuthFailure = true
    throw error
  }
  return {
    role: data?.role ?? 'member',
    gender: data?.gender ?? null,
    approvedAt: data?.approvedAt ?? null,
    isSeason: data?.isSeason ?? false,
    participationCount: data?.participationCount ?? null,
    pendingApprovalCount: Number.isInteger(data?.pendingApprovalCount) && data.pendingApprovalCount > 0 ? data.pendingApprovalCount : 0,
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
