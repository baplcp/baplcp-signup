// 只負責接收與顯示推播通知；刻意不攔截網路請求，也不快取任何檔案，
// 所以不會讓使用者卡在舊版頁面。
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()))

function inScopeUrl(target) {
  const scope = self.registration.scope
  try {
    const url = new URL(typeof target === 'string' ? target : './', scope).href
    return url.startsWith(scope) ? url : scope
  } catch {
    return scope
  }
}

self.addEventListener('push', event => {
  let data = {}
  try {
    data = event.data ? event.data.json() : {}
  } catch {
    data = {}
  }
  const title = typeof data.title === 'string' && data.title ? data.title : 'BAPLCP 排球報名'
  event.waitUntil(
    self.registration.showNotification(title, {
      body: typeof data.body === 'string' ? data.body : '',
      icon: inScopeUrl('images/app-icon-192.png'),
      data: { url: inScopeUrl(data.url) },
    })
  )
})

self.addEventListener('notificationclick', event => {
  event.notification.close()
  const url = inScopeUrl(event.notification.data && event.notification.data.url)
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async windows => {
      const existing = windows.find(client => client.url.startsWith(self.registration.scope))
      if (!existing) return self.clients.openWindow(url)
      await existing.focus()
      return existing.navigate(url).catch(() => self.clients.openWindow(url))
    })
  )
})
