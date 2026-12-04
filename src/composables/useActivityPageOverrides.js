import { computed, shallowReactive } from 'vue'

const AC_TARGET = Symbol('air conditioning')

export function useActivityPageOverrides({ getKey, getRevision, refresh }) {
  const patches = shallowReactive(new Map())

  function setPatch(target, field, patch) {
    const fields = { ...patches.get(target) }
    if (patch) fields[field] = patch
    else delete fields[field]
    if (Object.keys(fields).length) patches.set(target, fields)
    else patches.delete(target)
  }

  function paymentFields(target) {
    const fields = patches.get(target)
    if (!fields) return null
    return Object.fromEntries(Object.entries(fields).map(([field, patch]) => [field, patch.value]))
  }

  function applyPayments(registrations) {
    if (patches.size === 0 || (patches.size === 1 && patches.has(AC_TARGET))) return registrations
    return registrations.map(registration => {
      const fields = paymentFields(String(registration.id))
      let guests = registration.guests
      registration.guests?.forEach((guest, index) => {
        const guestFields = paymentFields(`guest:${guest.id}`)
        if (!guestFields) return
        if (guests === registration.guests) guests = [...guests]
        guests[index] = { ...guest, ...guestFields }
      })
      if (guests !== registration.guests) return { ...registration, ...fields, guests }
      return fields ? { ...registration, ...fields } : registration
    })
  }

  function reconcile(page, revision) {
    if (!patches.size) return
    const returned = new Map([[AC_TARGET, page.activity]])
    if (patches.size > 1 || !patches.has(AC_TARGET)) {
      for (const registrations of [page.pickup_registrations ?? [], page.season_registrations]) {
        for (const registration of registrations) {
          returned.set(String(registration.id), registration)
          for (const guest of registration.guests ?? []) returned.set(`guest:${guest.id}`, guest)
        }
      }
    }
    for (const [target, fields] of patches) {
      const item = returned.get(target)
      for (const [field, patch] of Object.entries(fields)) {
        if (patch.revision == null || patch.revision >= revision) continue
        const value = target === AC_TARGET ? item?.[field] : (item?.[field] ?? false)
        if (target !== AC_TARGET || !item || value === patch.value) setPatch(target, field, null)
      }
    }
  }

  async function update(target, field, value, write) {
    const key = getKey()
    const previous = patches.get(target)?.[field]
    if (!key || previous?.pending) return false

    const pending = { value, pending: true }
    setPatch(target, field, pending)
    try {
      await write(value)
    } catch (error) {
      if (key !== getKey()) return false
      // An earlier successful write can still be waiting for a matching read.
      setPatch(target, field, previous)
      throw error
    }
    if (key !== getKey()) return false

    const confirmed = { ...pending, revision: getRevision() }
    setPatch(target, field, confirmed)
    try {
      await refresh()
    } catch {
      // Retain the successful write while the page reports a failed refresh.
    } finally {
      if (key === getKey() && patches.get(target)?.[field] === confirmed) {
        setPatch(target, field, { ...confirmed, pending: false })
      }
    }
    return true
  }

  return {
    acEnabled: computed(() => patches.get(AC_TARGET)?.ac_enabled?.value),
    hasUnconfirmedRead: computed(() => [...patches.values()].some(fields => Object.values(fields).some(patch => patch.revision != null))),
    applyPayments,
    reconcile,
    updatePayment: update,
    updateAcEnabled: (enabled, write) => update(AC_TARGET, 'ac_enabled', enabled, write),
    clear: () => patches.clear(),
  }
}
