/*
 * Service Worker لإشعارات Web Push فقط (docs/PUSH_NOTIFICATIONS_PLAN.md §5.4).
 * بلا مستمع fetch ولا كاش — فلا يمسّ SSR ولا تنقّل الصفحات ولا سجل المتصفح.
 * كل push يعرض إشعاراً دائماً (شرط Apple، وإلا تسحب الإذن)، حتى لو فشل تحليل المحتوى.
 * المحتوى: { title, body, tag, url? } بلا مال ولا هاتف: موعد أو طلب تسجيل أو حجز زبون
 * للطاقم، أو نتيجة الطلب وتغيّر الموعد للزبون.
 */

/** مسار داخل الموقع أو null: رابط خارجي (`https://…` أو `//…` أو `/\\…`) يُهمَل */
function internalPath(value) {
  if (typeof value !== 'string' || !value.startsWith('/')) return null
  try {
    const url = new URL(value, self.location.origin)
    return url.origin === self.location.origin ? url.pathname + url.search : null
  } catch (error) {
    return null
  }
}

/** نوافذ التطبيق المفتوحة تتحدّث فوراً بدل انتظار دورتها. فشله لا يمسّ عرض الإشعار */
function tellWindows(tag) {
  return self.clients
    .matchAll({ type: 'window', includeUncontrolled: true })
    .then((windows) => windows.forEach((client) => client.postMessage({ type: 'push', tag })))
    .catch(() => {})
}

self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))

self.addEventListener('push', (event) => {
  let data = {}
  try {
    data = event.data ? event.data.json() : {}
  } catch (error) {
    data = {}
  }

  const title = typeof data.title === 'string' && data.title ? data.title : 'Golden Touch'
  const body = typeof data.body === 'string' && data.body ? data.body : 'لديك إشعار جديد'
  const tag = typeof data.tag === 'string' && data.tag ? data.tag : 'golden-touch'

  event.waitUntil(tellWindows(tag))
  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: '/icon-192.png',
      dir: 'rtl',
      lang: 'ar',
      // وسم الحجز: إعادة إرسال الحجز نفسه تستبدل إشعاره ولا تكرّره
      tag,
      renotify: true,
      vibrate: [200, 100, 200, 100, 200],
      data: { url: internalPath(data.url) },
    }),
  )
})

/** صفحة الزبون: ليست نافذة لتطبيق الطاقم ولو كانت على الجهاز نفسه */
const isPortal = (path) => path === '/book' || path.startsWith('/book/')

// D4: النقر يفتح الجدول (/)، وعلى يوم الحجز إن حدّده الإشعار. إن كان تطبيق الطاقم مفتوحاً نكتفي بإظهاره
// كي لا نقطع ما يعمل عليه المستخدم، والشريط في الجدول يعرض الجديد.
// إشعار له صفحة أخرى (url): تُظهَر إن كانت مفتوحة، وإلا تُفتح وحدها — ولا تُنقل نافذة مفتوحة عن مكانها.
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const target = internalPath(event.notification.data && event.notification.data.url) || '/'
  const path = new URL(target, self.location.origin).pathname
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
      const open = windows.find((client) => {
        if (!('focus' in client)) return false
        const current = new URL(client.url).pathname
        return path === '/' ? !isPortal(current) : current === path
      })
      return open ? open.focus() : self.clients.openWindow(target)
    }),
  )
})
