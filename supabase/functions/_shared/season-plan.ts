// 前端與 Edge Function 共用的純規則；資料庫函式仍負責最終把關。
// 一季 = 第一場所在月份起算三個月；後季 = 其餘月份；半年 = 全部日期。
export const SEASON_PLAN_QUARTER = 'quarter'
export const SEASON_PLAN_LATE_QUARTER = 'late-quarter'
export const SEASON_PLAN_HALF_YEAR = 'half-year'

export type SeasonPlan = typeof SEASON_PLAN_QUARTER | typeof SEASON_PLAN_LATE_QUARTER | typeof SEASON_PLAN_HALF_YEAR

export function normalizeSeasonPlan(seasonPlan: unknown): SeasonPlan {
  return seasonPlan === SEASON_PLAN_LATE_QUARTER || seasonPlan === SEASON_PLAN_HALF_YEAR ? seasonPlan : SEASON_PLAN_QUARTER
}

function sortedActivityDates(dates: string[] | null | undefined): string[] {
  return [...new Set((dates || []).filter(Boolean))].sort()
}

function cutoffFromFirstDate(firstDate: string): string {
  const [year, month] = firstDate.split('-').map(Number)
  const cutoffYear = month + 3 > 12 ? year + 1 : year
  const cutoffMonth = ((month + 2) % 12) + 1
  return `${cutoffYear}-${String(cutoffMonth).padStart(2, '0')}-01`
}

// 日期字串為 YYYY-MM-DD，可直接以字串比較先後。
export function seasonQuarterCutoff(dates: string[] | null | undefined): string | null {
  let firstDate: string | null = null
  for (const date of dates || []) {
    if (date && (!firstDate || date < firstDate)) firstDate = date
  }
  return firstDate ? cutoffFromFirstDate(firstDate) : null
}

export function seasonPlanCoversDateAtCutoff(plan: SeasonPlan, activityDate: string | null | undefined, cutoff: string | null): boolean {
  if (!activityDate) return false
  if (plan === SEASON_PLAN_HALF_YEAR) return true
  if (!cutoff) return false
  return plan === SEASON_PLAN_LATE_QUARTER ? activityDate >= cutoff : activityDate < cutoff
}

export function seasonPlanCoversDate(seasonPlan: unknown, activityDate: string | null | undefined, dates: string[] | null | undefined): boolean {
  if (!activityDate) return false

  const plan = normalizeSeasonPlan(seasonPlan)
  if (plan === SEASON_PLAN_HALF_YEAR) return true

  return seasonPlanCoversDateAtCutoff(plan, activityDate, seasonQuarterCutoff(dates))
}

export function seasonPlanDates(seasonPlan: unknown, dates: string[] | null | undefined): string[] {
  const sorted = sortedActivityDates(dates)
  const plan = normalizeSeasonPlan(seasonPlan)
  if (plan === SEASON_PLAN_HALF_YEAR || !sorted.length) return sorted

  const cutoff = cutoffFromFirstDate(sorted[0])
  return sorted.filter(activityDate => seasonPlanCoversDateAtCutoff(plan, activityDate, cutoff))
}

// 與資料庫 season_plans_overlap 相同：一季與後季不重疊，半年與任何方案都重疊。
export function seasonPlansOverlap(left: unknown, right: unknown): boolean {
  const leftPlan = normalizeSeasonPlan(left)
  const rightPlan = normalizeSeasonPlan(right)
  return leftPlan === rightPlan || leftPlan === SEASON_PLAN_HALF_YEAR || rightPlan === SEASON_PLAN_HALF_YEAR
}
