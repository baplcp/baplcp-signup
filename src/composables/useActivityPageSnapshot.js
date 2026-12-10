import { computed, ref, shallowRef } from 'vue'
import { useActivityPageOverrides } from './useActivityPageOverrides.js'
import { normalizeSeasonPlan, seasonPlanCoversDateAtCutoff, seasonQuarterCutoff } from '../utils/seasonPlan.js'
import { getTaiwanDateString } from '../utils/taiwanDate.js'

function selectedDate(activity) {
  if (!activity) return null
  if (activity.selected_activity_date) return activity.selected_activity_date
  const dates = [...(activity.dates || [])].sort()
  const today = getTaiwanDateString()
  return dates.find(date => date >= today) || dates[dates.length - 1] || null
}

export function useActivityPageSnapshot({ liffStore, loadPage, subscribe, unsubscribe, refreshDelay = 750 }) {
  const loadedPage = shallowRef(null)
  const page = computed(() => loadedPage.value?.data ?? null)
  const isSeasonPage = computed(() => loadedPage.value?.season ?? false)
  const activityData = computed(() => page.value?.activity ?? null)
  const resolvedDate = computed(() => selectedDate(activityData.value))
  const activityLoadState = ref('loading')
  const refreshFailed = ref(false)

  let key = null
  let revision = 0
  let channel = null
  let refreshTimer = null
  let refreshInFlight = false
  let refreshPending = false
  let latestRefresh = null

  const overrides = useActivityPageOverrides({ getKey: () => key, getRevision: () => revision, refresh })
  const seasonRegistrations = computed(() => overrides.applyPayments(page.value?.season_registrations ?? []))
  const registrations = computed(() => (isSeasonPage.value ? seasonRegistrations.value : overrides.applyPayments(page.value?.pickup_registrations ?? [])))
  const cancelledRegistrations = computed(() => registrations.value.filter(registration => registration.cancelled_at))
  const mySeasonRegistrations = computed(() =>
    seasonRegistrations.value.filter(registration => registration.user_id === liffStore.userId && !registration.cancelled_at && (!isSeasonPage.value || registration.is_self_registration))
  )
  const quarterCutoff = computed(() => seasonQuarterCutoff(activityData.value?.dates))
  const mySeasonRegistration = computed(() => {
    if (isSeasonPage.value) return mySeasonRegistrations.value[0] ?? null
    return mySeasonRegistrations.value.find(registration => seasonPlanCoversDateAtCutoff(normalizeSeasonPlan(registration.season_plan), resolvedDate.value, quarterCutoff.value)) ?? null
  })
  const myRegistration = computed(() => {
    if (isSeasonPage.value) return mySeasonRegistration.value
    return registrations.value.find(registration => registration.user_id === liffStore.userId && (!registration.cancelled_at || registration.guests?.some(guest => !guest.cancelled_at))) ?? null
  })
  const memberGenders = computed(() => {
    if (!page.value) return {}
    const genders = {}
    for (const list of [page.value.pickup_registrations ?? [], page.value.season_registrations]) {
      for (const registration of list) {
        if (registration.member_gender) genders[registration.user_id] = registration.member_gender
      }
    }
    if (liffStore.userId && liffStore.gender) genders[liffStore.userId] = liffStore.gender
    return genders
  })
  const acEnabled = computed(() => overrides.acEnabled.value ?? activityData.value?.ac_enabled ?? false)
  const acFeePerSession = computed(() => activityData.value?.ac_fee ?? 0)
  const isStale = computed(() => refreshFailed.value || overrides.hasUnconfirmedRead.value)

  function clearSubscription() {
    if (refreshTimer) clearTimeout(refreshTimer)
    refreshTimer = null
    refreshPending = false
    latestRefresh = null
    if (channel) unsubscribe(channel)
    channel = null
  }

  async function load(currentKey, initial) {
    const currentRevision = ++revision
    try {
      const pagePromise = loadPage(currentKey.id, currentKey.dateId, currentKey.season)
      const next = initial ? (await Promise.all([liffStore.initialize(), pagePromise]))[1] : await pagePromise
      if (currentRevision !== revision) return false
      if (!next?.activity) {
        if (initial) activityLoadState.value = 'not-found'
        else throw new Error('activity_not_found')
        return false
      }
      if (String(next.activity.id) !== String(currentKey.id)) throw new Error('activity_id_mismatch')
      if (!Array.isArray(next.season_registrations) || (!currentKey.season && !Array.isArray(next.pickup_registrations))) throw new Error('invalid_activity_page')

      overrides.reconcile(next, currentRevision)
      loadedPage.value = { data: next, season: currentKey.season }
      refreshFailed.value = false
      activityLoadState.value = 'ready'
      if (initial) {
        channel = subscribe(
          next.activity.id,
          () => {
            if (key === currentKey) scheduleRefresh()
          },
          {
            includeGuests: !currentKey.season,
            seasonOnly: currentKey.season,
            selectedDateId: next.activity.selected_activity_date_id,
          }
        )
      }
      return true
    } catch (error) {
      if (currentRevision !== revision) return false
      if (initial) activityLoadState.value = 'error'
      else refreshFailed.value = true
      throw error
    }
  }

  function open(nextKey) {
    key = { ...nextKey }
    clearSubscription()
    loadedPage.value = null
    overrides.clear()
    activityLoadState.value = 'loading'
    refreshFailed.value = false
    return load(key, true)
  }

  async function refresh() {
    if (!key || activityLoadState.value !== 'ready') return false
    const currentKey = key
    const pendingRefresh = load(currentKey, false).then(refreshed => {
      // A newer refresh for this page can apply the snapshot on behalf of this request.
      if (!refreshed && key === currentKey && latestRefresh !== pendingRefresh) return latestRefresh
      return refreshed
    })
    latestRefresh = pendingRefresh
    return pendingRefresh
  }

  async function flushRefresh() {
    if (refreshInFlight) {
      refreshPending = true
      return
    }
    refreshInFlight = true
    try {
      await refresh()
    } catch (error) {
      console.warn('Unable to refresh activity registration', error)
    } finally {
      refreshInFlight = false
      if (refreshPending) {
        refreshPending = false
        scheduleRefresh()
      }
    }
  }

  function scheduleRefresh() {
    if (refreshTimer) clearTimeout(refreshTimer)
    refreshTimer = setTimeout(() => {
      refreshTimer = null
      void flushRefresh()
    }, refreshDelay)
  }

  async function updatePayment(member, field, write) {
    if (member._memberType === 'guest') {
      if (member._guestId == null) return false
      const value = field === 'paid_court' ? member.paidCourt : member.paidAc
      return overrides.updatePayment(`guest:${member._guestId}`, field, !value, write)
    }

    const list = member._memberType === 'season_self' ? seasonRegistrations.value : registrations.value
    const registration = list.find(item => item.id === member._regId)
    if (!registration) return false
    return overrides.updatePayment(String(registration.id), field, !registration[field], write)
  }

  function dispose() {
    revision++
    key = null
    clearSubscription()
  }

  return {
    activityData,
    resolvedDate,
    activityLoadState,
    registrations,
    cancelledRegistrations,
    seasonRegistrations,
    myRegistration,
    mySeasonRegistration,
    mySeasonRegistrations,
    memberGenders,
    acEnabled,
    acFeePerSession,
    isStale,
    open,
    getPageKey: () => key,
    refresh,
    updatePayment,
    updateAcEnabled: overrides.updateAcEnabled,
    dispose,
  }
}
