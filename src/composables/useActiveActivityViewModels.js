import { computed, reactive } from 'vue'
import { formatTaiwanTime, getTaiwanDateString, getTaiwanWeekday } from '~/utils/taiwanDate'
import { SEASON_PLAN_LATE_QUARTER, SEASON_PLAN_QUARTER, seasonPlanLabel } from '~/utils/seasonPlan'
import { getSeasonTabMembers, getVacancyCount } from '~/utils/activityViewModelRules'
import { getActivityPageTheme } from '~/config/activityPageThemes'

const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六']

export function useActiveActivityViewModels({
  activityData,
  activityType,
  resolvedDate,
  signupInteraction,
  acEnabled,
  acFeePerSession,
  nowTick,
  memberList,
  cancelledMemberList,
  leaveMemberList,
  myRegistration,
  mySeasonRegistration,
  mySeasonRegistrations,
  activeSegment,
  isLoading,
}) {
  const { signupOpen, selectedSeasonPlan, mySeasonPlans, seasonPlans, availableSeasonPlans, selectableSeasonPlans, isSeasonLeaveMode, isRegistrationOpen, submittedTotal, hasSubmittedSignup } =
    signupInteraction
  const pageTheme = computed(() => getActivityPageTheme(activityType.value, resolvedDate.value))
  const pageClasses = computed(() => [{ 'signup-open': signupOpen.value }, `hero-${activityType.value}`, pageTheme.value?.className])
  const showHeroCat = computed(() => activityType.value === 'latest' || activityType.value === 'pickup' || activityType.value === 'season')
  const heroTitle = computed(() => {
    if (activityType.value === 'season') return activityData.value?.title || '季打報名'
    if (activityType.value === 'upcoming') return '即將到來的球局'
    if (activityType.value === 'ended') return '已結束的球局'
    if (activityType.value === 'pending') return ''
    return pageTheme.value?.heroTitle || '最新球局報名'
  })

  const summaryDate = computed(() => {
    if (!resolvedDate.value) return '—'
    const [, month, day] = resolvedDate.value.split('-')
    return `${Number(month)}.${day}`
  })
  const summaryWeekday = computed(() => (resolvedDate.value ? WEEKDAYS[getTaiwanWeekday(resolvedDate.value)] : '—'))
  const summaryTime = computed(() => {
    if (!activityData.value) return '—'
    return `${formatTaiwanTime(activityData.value.start_time)}-${formatTaiwanTime(activityData.value.end_time)}`
  })
  const summaryLocation = computed(() => activityData.value?.location || '—')
  const activitySessionCount = computed(() => activityData.value?.dates?.length ?? 0)
  const activityDates = computed(() => activityData.value?.dates || [])

  const selectedSeasonPlanDetail = computed(() => {
    const candidates = selectableSeasonPlans.value.length ? selectableSeasonPlans.value : availableSeasonPlans.value
    return candidates.find(plan => plan.plan === selectedSeasonPlan?.value) || candidates[0] || null
  })

  const seasonQuarterSessionCount = computed(() => availableSeasonPlans.value.find(plan => plan.plan === SEASON_PLAN_QUARTER)?.count ?? 0)
  // 已報名時摘要卡顯示自己報的方案加總，例如一季 + 後季。
  const registeredSeasonPlanDetails = computed(() => availableSeasonPlans.value.filter(plan => mySeasonPlans.value.includes(plan.plan)))
  const seasonDisplaySessionCount = computed(() => {
    if (activityType.value !== 'season') return 0
    if (registeredSeasonPlanDetails.value.length) return registeredSeasonPlanDetails.value.reduce((sum, plan) => sum + plan.count, 0)
    return selectedSeasonPlanDetail.value?.count ?? 0
  })

  const summaryFeeAmount = computed(() => {
    if (!activityData.value) return 255
    if (activityType.value === 'season') {
      if (registeredSeasonPlanDetails.value.length) return registeredSeasonPlanDetails.value.reduce((sum, plan) => sum + plan.total, 0)
      return selectedSeasonPlanDetail.value?.total ?? 0
    }
    const base = activityData.value.pickup_fee_per_session || activityData.value.season_fee_per_session || 0
    return acEnabled.value ? base + acFeePerSession.value : base
  })

  // 季打跨過一季分界點時，名單依期間分成兩頁（例如 7-9月、10-12月）；
  // 半年成員涵蓋兩段期間，兩頁都會出現。
  const seasonRangeTabs = computed(() => {
    if (activityType.value !== 'season') return []
    return seasonPlans.value
      .filter(plan => (plan.plan === SEASON_PLAN_QUARTER || plan.plan === SEASON_PLAN_LATE_QUARTER) && plan.count > 0)
      .map(plan => ({ label: plan.dateRange, plan: plan.plan, firstDate: plan.firstDate }))
  })
  const hasSeasonRangeTabs = computed(() => seasonRangeTabs.value.length > 1)
  const segmentTabs = computed(() => {
    if (activityType.value !== 'season') return ['臨打', '季打', '報名成功']
    return hasSeasonRangeTabs.value ? seasonRangeTabs.value.map(tab => tab.label) : ['全部']
  })
  // 還沒點選時預設顯示進行中的那一段：後季第一場到了就切到後季。
  const currentSegment = computed(() => {
    if (segmentTabs.value.includes(activeSegment.value)) return activeSegment.value
    if (!hasSeasonRangeTabs.value) return segmentTabs.value[0]
    const today = getTaiwanDateString(nowTick.value)
    const lateTab = seasonRangeTabs.value.find(tab => tab.plan === SEASON_PLAN_LATE_QUARTER)
    return lateTab?.firstDate && today >= lateTab.firstDate ? lateTab.label : seasonRangeTabs.value[0].label
  })
  const currentSeasonRangeTab = computed(() => seasonRangeTabs.value.find(tab => tab.label === currentSegment.value) || null)
  // 分頁內重新編號與判斷候補，因為每一段期間的名額是分開計算的。
  const seasonTabMemberList = computed(() => {
    const tab = currentSeasonRangeTab.value
    return getSeasonTabMembers(memberList.value, tab?.plan, activityData.value?.single_capacity)
  })

  const vacancyCount = computed(() => {
    if (activityType.value === 'season') {
      return getVacancyCount('season', activityData.value?.season_capacity, seasonTabMemberList.value)
    }
    return getVacancyCount(activityType.value, activityData.value?.single_capacity, memberList.value)
  })

  const filteredMemberList = computed(() => {
    if (activityType.value === 'season') return seasonTabMemberList.value
    if (activeSegment.value === '臨打') return memberList.value.filter(member => !member.isSeason || member.isRejoined)
    if (activeSegment.value === '季打') return memberList.value.filter(member => member.isSeason)
    if (activeSegment.value === '報名成功') return memberList.value.filter(member => !member.status)
    return memberList.value
  })
  // 男女人數只算報名成功（正取）的人，不含候補；只在「報名成功」分頁顯示
  const genderCounts = computed(() => {
    const confirmedMembers = memberList.value.filter(member => !member.status)
    return {
      male: confirmedMembers.filter(member => member.gender === 'male').length,
      female: confirmedMembers.filter(member => member.gender === 'female').length,
    }
  })
  const hasVisibleSectionBelow = computed(() => {
    const showCancelled = cancelledMemberList.value.length > 0 && isRegistrationOpen.value && (activityType.value === 'season' || activeSegment.value === '臨打')
    const showLeave = leaveMemberList.value.length > 0 && activeSegment.value === '季打'
    return showCancelled || showLeave
  })
  const memberBottomSpacing = computed(() => {
    if (isLoading.value || filteredMemberList.value.length === 0) return 0
    return hasVisibleSectionBelow.value ? 0 : 100
  })
  const showCancelledMemberList = computed(() => cancelledMemberList.value.length > 0 && isRegistrationOpen.value && (activityType.value === 'season' || activeSegment.value === '臨打'))
  const cancelledMemberListLabel = computed(() => (activityType.value === 'season' ? '已取消季打' : '已取消報名'))
  const showLeaveMemberList = computed(() => leaveMemberList.value.length > 0 && activeSegment.value === '季打')

  const summaryFee = computed(() => submittedTotal.value * summaryFeeAmount.value)
  const myFullyPaid = computed(() => {
    if (!hasSubmittedSignup.value || !myRegistration.value) return false
    const acRequired = acEnabled.value && acFeePerSession.value > 0
    if (activityType.value === 'season') {
      return (mySeasonRegistrations?.value || []).every(registration => registration.paid_court && (!acRequired || registration.paid_ac))
    }
    const registration = myRegistration.value
    if (registration.is_self_registration && !registration.cancelled_at && (!registration.paid_court || (acRequired && !registration.paid_ac))) return false
    return (registration.guests || []).filter(guest => !guest.cancelled_at).every(guest => guest.paid_court && (!acRequired || guest.paid_ac))
  })
  const myWaitlistedCount = computed(() => {
    const myRegIds = new Set([myRegistration.value?.id, mySeasonRegistration.value?.id].filter(Boolean))
    // 只報群外、自己沒報名時，這筆報名沒有 id，所以群外朋友改用自己的 id 比對。
    const myGuestIds = new Set((myRegistration.value?.guests || []).map(guest => guest.id).filter(Boolean))
    if (!myRegIds.size && !myGuestIds.size) return 0
    return memberList.value.filter(member => member.status === '候補' && (member._memberType === 'guest' ? myGuestIds.has(member._guestId) : myRegIds.has(member._regId))).length
  })

  const summaryStatusText = computed(() => {
    if (activityType.value === 'season') {
      if (submittedTotal.value > 0) {
        if (myFullyPaid.value) return `已報名${mySeasonPlans.value.length ? mySeasonPlans.value.map(seasonPlanLabel).join('、') : seasonPlanLabel(selectedSeasonPlan?.value)}`
        return '尚未繳費'
      }
      return '未報名'
    }
    if (isSeasonLeaveMode.value && submittedTotal.value === 0) {
      return (mySeasonRegistration.value?.leave_dates || []).includes(resolvedDate.value) ? '已請假' : '季打成員'
    }
    if (!hasSubmittedSignup.value) return '無報名'
    const waitlisted = myWaitlistedCount.value
    if (waitlisted <= 0) return `成功卡位 ${submittedTotal.value} 位`
    if (waitlisted >= submittedTotal.value) return `候補中 ${submittedTotal.value} 位`
    return `成功卡位 ${submittedTotal.value - waitlisted} 位／候補 ${waitlisted} 位`
  })
  const summaryFeeLabel = computed(() => {
    if (!hasSubmittedSignup.value) return `費用 ${summaryFeeAmount.value} 元`
    return `費用 ${summaryFee.value} 元，${myFullyPaid.value ? '已繳' : '未繳'}`
  })
  const summaryCardProps = computed(() => ({
    date: activityType.value === 'season' ? '' : summaryDate.value,
    weekday: activityType.value === 'season' ? '' : summaryWeekday.value,
    time: summaryTime.value,
    location: summaryLocation.value,
    sessionCount: activityType.value === 'season' ? seasonDisplaySessionCount.value : 0,
    statusLabel: '狀態',
    statusValue: summaryStatusText.value,
    statusTone: hasSubmittedSignup.value ? 'success' : 'default',
    feeAmount: activityType.value === 'season' ? summaryFeeAmount.value : hasSubmittedSignup.value ? summaryFee.value : summaryFeeAmount.value,
    feeState: activityType.value !== 'season' && hasSubmittedSignup.value ? (myFullyPaid.value ? '已繳' : '未繳') : '',
    feeStateTone: hasSubmittedSignup.value && myFullyPaid.value ? 'success' : 'default',
    feeAriaLabel: summaryFeeLabel.value,
    vacancyLabel: activityType.value === 'season' ? '季打缺' : '臨打缺',
    vacancyValue: vacancyCount.value,
    vacancyTone: activityType.value === 'season' ? 'orange' : 'teal',
  }))

  return {
    resolvedDate,
    activity: reactive({
      activityData,
      pageClasses,
      pageTheme,
      showHeroCat,
      heroTitle,
      isLoading,
    }),
    summary: reactive({
      summaryDate,
      summaryWeekday,
      summaryTime,
      summaryLocation,
      activitySessionCount,
      activityDates,
      seasonQuarterSessionCount,
      summaryFeeAmount,
      vacancyCount,
      hasSubmittedSignup,
      summaryFee,
      myFullyPaid,
      summaryStatusText,
      summaryFeeLabel,
      summaryCardProps,
    }),
    members: reactive({
      activeSegment: currentSegment,
      segmentTabs,
      filteredMemberList,
      genderCounts,
      memberBottomSpacing,
      cancelledMemberList,
      leaveMemberList,
      hasVisibleSectionBelow,
      showCancelledMemberList,
      cancelledMemberListLabel,
      showLeaveMemberList,
    }),
  }
}
