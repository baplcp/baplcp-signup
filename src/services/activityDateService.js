import { supabase } from '~/utils/supabase'

export async function fetchActivityDates(activityIds) {
  const ids = [...new Set((activityIds || []).filter(Boolean))]
  if (!ids.length) return []

  const query = supabase.from('activity_dates').select('id, season_id, activity_date').in('season_id', ids)

  const { data, error } = await query.order('season_id', { ascending: true }).order('activity_date', { ascending: true })
  if (error) throw error
  return data || []
}

export async function fetchActivityDatesByIds(activityDateIds) {
  const ids = [...new Set((activityDateIds || []).filter(Boolean))]
  if (!ids.length) return []

  const { data, error } = await supabase.from('activity_dates').select('id, season_id, activity_date').in('id', ids)
  if (error) throw error
  return data || []
}

export function groupActivityDates(activityDates) {
  return (activityDates || []).reduce((datesByActivityId, activityDate) => {
    const dates = datesByActivityId.get(activityDate.season_id) || []
    dates.push(activityDate.activity_date)
    datesByActivityId.set(activityDate.season_id, dates)
    return datesByActivityId
  }, new Map())
}
