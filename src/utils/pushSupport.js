// 判斷這個瀏覽器環境能不能訂閱 Web Push，回傳值對應通知對話框要顯示的說明。
export function detectPushEnvironment({ userAgent = '', platform = '', maxTouchPoints = 0, standalone = false, hasPushApi = false } = {}) {
  const isIos = /iPad|iPhone|iPod/.test(userAgent) || (platform === 'MacIntel' && maxTouchPoints > 1)
  // LINE 內建瀏覽器不支援推播，也無法加入主畫面。
  if (/\bLine\//i.test(userAgent)) return isIos ? 'line-ios' : 'line-android'
  // iPhone／iPad 只有從主畫面開啟的版本才能訂閱。
  if (isIos && !standalone) return 'ios-needs-install'
  return hasPushApi ? 'ready' : 'unsupported'
}

export function readPushEnvironment() {
  return detectPushEnvironment({
    userAgent: navigator.userAgent,
    platform: navigator.platform,
    maxTouchPoints: navigator.maxTouchPoints,
    standalone: window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true,
    hasPushApi: 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window,
  })
}

export function vapidKeyToBytes(key) {
  const base64 = key.replace(/-/g, '+').replace(/_/g, '/')
  const binary = atob(base64 + '='.repeat((4 - (base64.length % 4)) % 4))
  return Uint8Array.from(binary, char => char.charCodeAt(0))
}
