import { computed, ref } from 'vue'
import { normalizeSeasonPlan, seasonPlanLabel } from '~/utils/seasonPlan'

function formatRegistrationOpenTime(decisions) {
  return decisions.registrationOpenAt.value ? decisions.registrationOpenAt.value.toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Taipei' }) : '—'
}

const SEASON_PLAN_ERROR_COPY = {
  season_plan_overlap: '你已報名涵蓋相同場次的方案，請先處理既有報名。',
  registration_closed: '這個方案已截止報名。',
  season_plan_started: '這個方案已開打，無法再報名。',
  registration_not_open: '這個方案尚未開放報名。',
  season_plan_unavailable: '這個方案目前無法報名。',
}

export function useSignupSubmission({
  identity,
  activityData,
  activityType,
  resolvedDate,
  myRegistration,
  mySeasonRegistration,
  mySeasonRegistrations,
  getPageKey = () => activityData.value?.id,
  refreshSnapshot,
  decisions,
  writeRegistration,
  signupState,
  showGuestValidation,
  selectedSeasonPlan,
  isSignupChanged,
  setSuccessDialogOpen,
  setSignupOpen,
  seasonCancelOpen,
  seasonPlanOpen,
}) {
  const isSubmitting = ref(false)
  // 一季 + 後季的人要指定取消哪一個方案；null 表示取消全部季打報名。
  const seasonCancelPlan = ref(null)
  const seasonCancelPlanLabel = computed(() => (seasonCancelPlan.value ? seasonPlanLabel(seasonCancelPlan.value) : '季打'))

  // A write can finish after navigation. Only refresh and show its result on the original page.
  async function refreshAfterWrite(pageKey) {
    if (pageKey !== getPageKey()) return null
    let refreshed = false
    try {
      refreshed = (await refreshSnapshot()) !== false
    } catch {
      // The caller reports that the successful write has not appeared in the list yet.
    }
    return pageKey === getPageKey() ? refreshed : null
  }

  function withRefreshNotice(copy, refreshed) {
    return refreshed ? copy : `${copy} 名單暫時未同步，請稍後重新整理。`
  }

  async function submitSignup() {
    if (isSubmitting.value) return
    const pageKey = getPageKey()
    isSubmitting.value = true
    try {
      await doSubmitSignup(pageKey)
    } finally {
      isSubmitting.value = false
    }
  }

  async function doSubmitSignup(pageKey) {
    await identity.initialize()
    if (pageKey !== getPageKey()) return
    if (!identity.userId) {
      setSuccessDialogOpen(true, {
        title: '請先登入',
        copy: '需要以 LINE 帳號登入才能送出報名，點擊下方按鈕前往 LINE 登入。',
        buttonText: '以 LINE 登入',
        onButtonClick: () => identity.login(),
      })
      return
    }

    const isPureSeasonLeave = decisions.isSeasonLeaveMode.value && signupState.guest === 0
    if (!decisions.isRegistrationOpen.value && !isPureSeasonLeave) {
      const openTime = formatRegistrationOpenTime(decisions)
      setSuccessDialogOpen(true, { title: '報名尚未開放', copy: `報名將於 ${openTime} 開放，你可以先填好資料，時間到再送出。`, buttonText: '知道了' })
      return
    }

    const missingGender = signupState.guests.slice(0, signupState.guest).some(guest => !guest.gender)
    if (missingGender) {
      showGuestValidation.value = true
      setSuccessDialogOpen(true, { title: '請選擇性別', copy: '每位群外朋友都需要選擇性別，請補齊後再送出。', buttonText: '回去填寫' })
      return
    }

    if (decisions.isSeasonLeaveMode.value) {
      const seasonRegistration = mySeasonRegistration.value
      const isCurrentlyOnLeave = (seasonRegistration?.leave_dates || []).includes(resolvedDate.value)
      const newSelf = signupState.self
      const leaveStatusChanged = (newSelf === 0) !== isCurrentlyOnLeave
      const guestTotal = signupState.guest
      try {
        await writeRegistration({
          action: 'season-leave',
          activityId: activityData.value?.id,
          activityDate: resolvedDate.value,
          selfCount: newSelf,
          guestCount: guestTotal,
          guests: signupState.guests.slice(0, guestTotal),
        })
        const refreshed = await refreshAfterWrite(pageKey)
        if (refreshed === null) return
        setSignupOpen(false, { restoreFocus: false })
        const title = leaveStatusChanged && guestTotal === 0 ? (newSelf === 0 ? '已請假' : '已取消請假') : '已更新'
        const copy = leaveStatusChanged && guestTotal === 0 ? (newSelf === 0 ? '已為此場次請假，名額將釋出給臨打。' : '已取消請假，你將重新加入此場次名單。') : '出席狀態與群外報名已更新。'
        setSuccessDialogOpen(true, { title, copy: withRefreshNotice(copy, refreshed), buttonText: '確認' })
      } catch {
        if (pageKey !== getPageKey()) return
        setSuccessDialogOpen(true, { title: '操作失敗', copy: '請稍後再試。', buttonText: '確認' })
      }
      return
    }

    if (!isSignupChanged.value) return
    const total = decisions.signupTotal.value
    const previousTotal = decisions.submittedTotal.value
    const isUpdatingExistingSignup = previousTotal > 0
    if (total <= 0 && previousTotal <= 0) {
      setSuccessDialogOpen(true, { title: '還沒有選擇人數', copy: '目前沒有任何人被加入報名，請先選擇「我」或「群外」人數後再送出。', buttonText: '回去選人' })
      return
    }

    try {
      await writeRegistration({
        action: 'save-registration',
        activityId: activityData.value?.id,
        activityDate: activityType.value === 'season' ? null : resolvedDate.value,
        selfCount: total <= 0 ? 0 : signupState.self,
        guestCount: total <= 0 ? 0 : signupState.guest,
        guests: total <= 0 ? [] : signupState.guests.slice(0, signupState.guest),
      })
      const refreshed = await refreshAfterWrite(pageKey)
      if (refreshed === null) return
      setSignupOpen(false, { restoreFocus: false })
      const copy = total <= 0 ? '已取消本次報名。' : isUpdatingExistingSignup ? `報名人數已更新為 ${total} 位。` : `已送出 ${total} 位的報名。`
      setSuccessDialogOpen(true, {
        title: total <= 0 ? '報名已取消' : isUpdatingExistingSignup ? '報名已更新' : '報名已送出',
        copy: withRefreshNotice(copy, refreshed),
        buttonText: '確認',
      })
    } catch {
      if (pageKey !== getPageKey()) return
      setSuccessDialogOpen(true, { title: total <= 0 ? '取消失敗' : '報名失敗', copy: total <= 0 ? '取消時發生錯誤，請稍後再試。' : '送出時發生錯誤，請稍後再試。', buttonText: '確認' })
    }
  }

  async function handleCtaClick() {
    if (activityType.value !== 'season') {
      setSignupOpen(true)
      return
    }
    if (decisions.isSeasonRegistrationClosed.value && !decisions.hasSubmittedSignup.value) return
    if (decisions.hasSubmittedSignup.value) {
      // 還能加報其他方案時（例如已報一季續報後季）開啟方案選單，選單內不提供取消。
      if (decisions.selectableSeasonPlans.value.length) {
        seasonPlanOpen.value = true
        return
      }
      // 同時報了多個方案時暫不開放自行取消，避免一次取消錯方案。
      if ((mySeasonRegistrations?.value?.length ?? 0) > 1) {
        setSuccessDialogOpen(true, { title: '已報名多個方案', copy: '若需取消季打報名，請直接聯繫主揪處理。', buttonText: '知道了' })
        return
      }
      requestSeasonCancel(mySeasonRegistrations?.value?.[0]?.season_plan)
      return
    }
    // 還沒開放時先說明開放時間，不要開啟一張都不能選的方案選單；
    // 若是全部方案都已開打或已截止，就讓方案選單自己說明原因。
    if (!decisions.selectableSeasonPlans.value.length && decisions.registrationOpenAt.value) {
      const openTime = formatRegistrationOpenTime(decisions)
      setSuccessDialogOpen(true, { title: '報名尚未開放', copy: `季打報名將於 ${openTime} 開放。`, buttonText: '知道了' })
      return
    }
    seasonPlanOpen.value = true
  }

  async function handleSeasonPlanConfirm(plan) {
    if (isSubmitting.value) return
    const requestedPlan = plan || 'quarter'
    selectedSeasonPlan.value = requestedPlan
    seasonPlanOpen.value = false
    isSubmitting.value = true
    try {
      await directSeasonRegister(requestedPlan, getPageKey())
    } finally {
      isSubmitting.value = false
    }
  }

  async function directSeasonRegister(plan, pageKey) {
    await identity.initialize()
    if (pageKey !== getPageKey()) return
    if (!identity.userId) {
      identity.login()
      return
    }
    if (!decisions.isRegistrationOpen.value) {
      const openTime = formatRegistrationOpenTime(decisions)
      setSuccessDialogOpen(true, { title: '報名尚未開放', copy: `季打報名將於 ${openTime} 開放。`, buttonText: '知道了' })
      return
    }
    try {
      await writeRegistration({ action: 'direct-season-register', activityId: activityData.value?.id, seasonPlan: plan })
      identity.isSeason = true
      const refreshed = await refreshAfterWrite(pageKey)
      if (refreshed === false) setSuccessDialogOpen(true, { title: '報名已送出', copy: '報名已完成，但名單暫時未同步，請稍後重新整理。', buttonText: '確認' })
    } catch (error) {
      if (pageKey !== getPageKey()) return
      const knownReason = SEASON_PLAN_ERROR_COPY[error?.message]
      setSuccessDialogOpen(true, { title: knownReason ? '無法報名此方案' : '報名失敗', copy: knownReason || '送出時發生錯誤，請稍後再試。', buttonText: '確認' })
      void refreshAfterWrite(pageKey)
    }
  }

  function requestSeasonCancel(plan) {
    if (decisions.isSeasonRegistrationClosed.value) {
      seasonPlanOpen.value = false
      setSuccessDialogOpen(true, { title: '已超過截止時間', copy: '若需取消季打報名，請直接聯繫主揪處理。', buttonText: '知道了' })
      return
    }
    seasonCancelPlan.value = plan ? normalizeSeasonPlan(plan) : null
    seasonPlanOpen.value = false
    seasonCancelOpen.value = true
  }

  async function confirmSeasonCancel() {
    if (isSubmitting.value) return
    seasonCancelOpen.value = false
    if (!myRegistration.value) return

    const pageKey = getPageKey()
    const plan = seasonCancelPlan.value
    const remainingPlans = (mySeasonRegistrations?.value || []).filter(registration => plan && normalizeSeasonPlan(registration.season_plan) !== plan)
    isSubmitting.value = true
    try {
      await writeRegistration({ action: 'season-cancel', activityId: activityData.value?.id, ...(plan ? { seasonPlan: plan } : {}) })
      const refreshed = await refreshAfterWrite(pageKey)
      if (refreshed === null) return
      identity.isSeason = refreshed ? (mySeasonRegistrations?.value?.length ?? 0) > 0 : remainingPlans.length > 0
      if (!refreshed) setSuccessDialogOpen(true, { title: '報名已取消', copy: '取消已完成，但名單暫時未同步，請稍後重新整理。', buttonText: '確認' })
    } catch {
      if (pageKey !== getPageKey()) return
      setSuccessDialogOpen(true, { title: '取消失敗', copy: '請稍後再試。', buttonText: '確認' })
    } finally {
      isSubmitting.value = false
    }
  }

  return {
    isSubmitting,
    submitSignup,
    handleCtaClick,
    handleSeasonPlanConfirm,
    confirmSeasonCancel,
    seasonCancelPlanLabel,
  }
}
