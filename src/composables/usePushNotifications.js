import { ref } from 'vue'
import { fetchPushPublicKey, removePushSubscription, savePushSubscription } from '~/services/pushService'
import { useLiffStore } from '~/stores/liff'
import { buildExternalBrowserUrl, readPushEnvironment, vapidKeyToBytes } from '~/utils/pushSupport'

const SERVICE_WORKER_URL = import.meta.env.BASE_URL + 'sw.js'

// 測試站的路徑在正式站底下，所以要確認拿到的是這個站自己的 service worker。
async function ownRegistration() {
  const scope = new URL(import.meta.env.BASE_URL, window.location.href).href
  const registration = await navigator.serviceWorker.getRegistration(scope)
  return registration?.scope === scope ? registration : null
}

function waitUntilActive(registration) {
  if (registration.active) return Promise.resolve()
  const worker = registration.installing || registration.waiting
  return new Promise((resolve, reject) => {
    worker.addEventListener('statechange', () => {
      if (worker.state === 'activated') resolve()
      else if (worker.state === 'redundant') reject(new Error('service_worker_failed'))
    })
  })
}

// status：checking、line-ios、line-android、ios-needs-install、unsupported、
// unavailable（伺服器尚未設定金鑰）、denied、off、on
export function usePushNotifications() {
  const liffStore = useLiffStore()
  const status = ref('checking')
  const busy = ref(false)
  const error = ref('')

  async function refresh() {
    error.value = ''
    const environment = readPushEnvironment()
    if (environment !== 'ready') {
      status.value = environment
      return
    }
    if (Notification.permission === 'denied') {
      status.value = 'denied'
      return
    }
    try {
      const registration = await ownRegistration()
      const subscription = await registration?.pushManager.getSubscription()
      status.value = subscription && Notification.permission === 'granted' ? 'on' : 'off'
    } catch {
      status.value = 'off'
    }
  }

  async function enable() {
    if (busy.value) return
    busy.value = true
    error.value = ''
    try {
      // iOS 要求權限請求直接跟在點擊之後，所以放在所有其他 await 之前。
      const permission = await Notification.requestPermission()
      if (permission !== 'granted') {
        status.value = permission === 'denied' ? 'denied' : 'off'
        return
      }
      const publicKey = await fetchPushPublicKey(liffStore)
      if (!publicKey) {
        status.value = 'unavailable'
        return
      }
      const registration = await navigator.serviceWorker.register(SERVICE_WORKER_URL)
      await waitUntilActive(registration)
      const options = { userVisibleOnly: true, applicationServerKey: vapidKeyToBytes(publicKey) }
      let subscription
      try {
        subscription = await registration.pushManager.subscribe(options)
      } catch (subscribeError) {
        // 伺服器金鑰換過時，舊訂閱要先退訂才能重新訂閱。
        const existing = await registration.pushManager.getSubscription()
        if (!existing) throw subscribeError
        await existing.unsubscribe()
        subscription = await registration.pushManager.subscribe(options)
      }
      await savePushSubscription(liffStore, subscription.toJSON())
      status.value = 'on'
    } catch (enableError) {
      console.warn('enable push failed', enableError)
      error.value = '開啟失敗，請稍後再試一次。'
      await refresh().catch(() => {})
      error.value = '開啟失敗，請稍後再試一次。'
    } finally {
      busy.value = false
    }
  }

  async function disable() {
    if (busy.value) return
    busy.value = true
    error.value = ''
    try {
      const registration = await ownRegistration()
      const subscription = await registration?.pushManager.getSubscription()
      if (subscription) {
        await removePushSubscription(liffStore, subscription.endpoint)
        await subscription.unsubscribe()
      }
      status.value = 'off'
    } catch (disableError) {
      console.warn('disable push failed', disableError)
      error.value = '關閉失敗，請稍後再試一次。'
    } finally {
      busy.value = false
    }
  }

  // LINE 內建瀏覽器不能訂閱，直接把目前頁面丟到手機的預設瀏覽器。
  function openInExternalBrowser() {
    liffStore.openExternalBrowser(buildExternalBrowserUrl(window.location.href))
  }

  return { status, busy, error, refresh, enable, disable, openInExternalBrowser }
}
