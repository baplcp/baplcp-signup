import { reactive, ref } from 'vue'
import { invokeRegistrationAction } from '~/services/registrationService'

export function useRegistrationAdminActions({
  liffStore,
  activityData,
  getActivityId,
  getActivityDate,
  getPageKey,
  registrations,
  fetchRegistrations,
  updatePayment,
  applyAcUpdate,
  focusElement,
  setSuccessDialogOpen,
}) {
  const removeDialog = reactive({ open: false, member: null })
  const removeConfirmButton = ref(null)

  async function togglePayment(member, field) {
    try {
      // 季打報名頁的名單是沒有場次日期的季報名列，後端須以 season_self 比對。
      const isSeasonRegistration = member._memberType === 'season_self' || member._isSeasonSignup === true
      await updatePayment(member, field, paid => {
        return invokeRegistrationAction(liffStore, {
          action: 'admin-set-payment',
          activityId: activityData.value?.id,
          activityDate: isSeasonRegistration ? null : getActivityDate(),
          registrationId: member._regId || null,
          memberType: isSeasonRegistration ? 'season_self' : member._memberType,
          guestId: member._guestId,
          field,
          paid,
        })
      })
    } catch {
      setSuccessDialogOpen(true, { title: '繳費狀態更新失敗', copy: '請稍後再試。', buttonText: '確認' })
    }
  }

  function handleRemoveRequest(member) {
    removeDialog.member = member
    removeDialog.open = true
    focusElement(removeConfirmButton)
  }

  function cancelRemove() {
    removeDialog.open = false
    removeDialog.member = null
  }

  async function confirmRemove() {
    const member = removeDialog.member
    removeDialog.open = false
    removeDialog.member = null
    const registration = registrations.value.find(item => item.id === member?._regId)
    if (member?._memberType !== 'guest' && !registration) return
    // 只有季打報名頁能移除季報名；單次場次頁的季打成員不在 registrations 內，上面已略過。
    const isSeasonRegistration = member._isSeasonSignup === true
    const pageKey = getPageKey()
    try {
      await invokeRegistrationAction(liffStore, {
        action: 'admin-remove-member',
        activityId: activityData.value?.id,
        activityDate: isSeasonRegistration ? null : getActivityDate(),
        registrationId: registration?.id || null,
        memberType: isSeasonRegistration ? 'season_self' : member._memberType,
        guestId: member._guestId,
      })
    } catch {
      if (pageKey === getPageKey()) {
        setSuccessDialogOpen(true, { title: '移除成員失敗', copy: '請稍後再試。', buttonText: '確認' })
      }
      return
    }

    if (pageKey === getPageKey()) {
      try {
        await fetchRegistrations()
      } catch {
        // The snapshot marks the current list stale after a failed read.
      }
    }
  }

  async function updateAcEnabled(enabled) {
    const activityId = getActivityId() || activityData.value?.id
    if (!activityId) return
    try {
      await applyAcUpdate(enabled, () => invokeRegistrationAction(liffStore, { action: 'admin-update-ac', activityId, enabled }))
    } catch {
      setSuccessDialogOpen(true, {
        title: '冷氣設定更新失敗',
        copy: '設定尚未變更，請稍後再試。',
        buttonText: '確認',
      })
    }
  }

  return {
    removeDialog,
    removeConfirmButton,
    togglePayment,
    handleRemoveRequest,
    cancelRemove,
    confirmRemove,
    updateAcEnabled,
  }
}
