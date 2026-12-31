// 判斷這個瀏覽器環境能不能訂閱 Web Push，回傳值對應通知對話框要顯示的說明。
export function detectPushEnvironment({ userAgent = '', platform = '', maxTouchPoints = 0, standalone = false, hasPushApi = false } = {}) {
  const isIos = /iPad|iPhone|iPod/.test(userAgent) || (platform === 'MacIntel' && maxTouchPoints > 1)
  // LINE 內建瀏覽器不支援推播，也無法加入主畫面。
  if (/\bLine\//i.test(userAgent)) return isIos ? 'line-ios' : 'line-android'
  // iPhone／iPad 只有從主畫面開啟的版本才能訂閱。
  if (isIos && !standalone) return 'ios-needs-install'
  return hasPushApi ? 'ready' : 'unsupported'
}

function isStandalone() {
  return window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true
}

export function readPushEnvironment() {
  return detectPushEnvironment({
    userAgent: navigator.userAgent,
    platform: navigator.platform,
    maxTouchPoints: navigator.maxTouchPoints,
    standalone: isStandalone(),
    hasPushApi: 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window,
  })
}

export function vapidKeyToBytes(key) {
  const base64 = key.replace(/-/g, '+').replace(/_/g, '/')
  const binary = atob(base64 + '='.repeat((4 - (base64.length % 4)) % 4))
  return Uint8Array.from(binary, char => char.charCodeAt(0))
}

const PUSH_SETUP_PARAM = 'pushSetup'
const EXTERNAL_BROWSER_PARAM = 'openExternalBrowser'
const PUSH_SETUP_REQUEST_KEY = 'baplcp:push-setup-requested-at'
const PUSH_SETUP_REQUEST_TTL_MS = 10 * 60 * 1000
const PUSH_PROMPTED_KEY = 'baplcp:push-prompted'

// LINE 看到 openExternalBrowser=1 會改用手機的預設瀏覽器開啟；
// pushSetup 讓外部瀏覽器開啟後直接接著顯示通知設定。原本的查詢參數（登入回跳等）不帶過去。
export function buildExternalBrowserUrl(href) {
  const url = new URL(href)
  url.search = ''
  url.searchParams.set(EXTERNAL_BROWSER_PARAM, '1')
  url.searchParams.set(PUSH_SETUP_PARAM, '1')
  return url.href
}

// 回傳拿掉跳轉參數後的網址；網址沒有帶 pushSetup 時回傳 null。
export function stripPushSetupParams(href) {
  const url = new URL(href)
  if (!url.searchParams.has(PUSH_SETUP_PARAM)) return null
  url.searchParams.delete(PUSH_SETUP_PARAM)
  url.searchParams.delete(EXTERNAL_BROWSER_PARAM)
  return url.href
}

// 從 LINE 跳到外部瀏覽器後，記下「要接著設定通知」並把網址清乾淨。
// 登入可能會離開頁面再回來（甚至換分頁），所以記在 localStorage 並設期限。
export function capturePushSetupRequest() {
  try {
    const cleanUrl = stripPushSetupParams(window.location.href)
    if (!cleanUrl) return
    localStorage.setItem(PUSH_SETUP_REQUEST_KEY, String(Date.now()))
    window.history.replaceState(window.history.state, '', cleanUrl)
  } catch (error) {
    console.warn('capture push setup request failed', error)
  }
}

// 登入完成後是否要自動打開通知對話框：剛從 LINE 跳過來，或第一次從主畫面圖示開啟。
export function consumePushSetupRequest() {
  try {
    const requestedAt = Number(localStorage.getItem(PUSH_SETUP_REQUEST_KEY))
    localStorage.removeItem(PUSH_SETUP_REQUEST_KEY)
    if (requestedAt && Date.now() - requestedAt < PUSH_SETUP_REQUEST_TTL_MS) return true

    if (!isStandalone() || localStorage.getItem(PUSH_PROMPTED_KEY)) return false
    localStorage.setItem(PUSH_PROMPTED_KEY, '1')
    return 'Notification' in window && Notification.permission === 'default'
  } catch (error) {
    return false
  }
}
