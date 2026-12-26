/**
 * اشتراك Web Push في هذا المتصفح. **واحد لكل متصفح** (العامل والمفتاح نفساهما)، يتشاركه حساب الطاقم
 * (usePush) وبوابة الزبون (usePortalPush)، ولكلٍّ سجلّه على الخادم.
 */
import { platformOf, pushSupport, urlBase64ToUint8Array, type PushSupport } from './push.ts'

export function browserPushSupport(): PushSupport {
  return pushSupport({
    hasServiceWorker: 'serviceWorker' in navigator,
    hasPushManager: 'PushManager' in window,
    hasNotification: 'Notification' in window,
    isIos: platformOf(navigator.userAgent, navigator.maxTouchPoints) === 'ios',
    isStandalone:
      window.matchMedia('(display-mode: standalone)').matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true,
  })
}

/** الاشتراك المحلي مرتبط بمفتاح VAPID؛ تغيّر المفتاح على الخادم يلزمه اشتراك جديد */
function sameKey(sub: PushSubscription, key: Uint8Array): boolean {
  const current = sub.options.applicationServerKey
  if (!current) return false
  const bytes = new Uint8Array(current)
  return bytes.length === key.length && bytes.every((b, i) => b === key[i])
}

/** الاشتراك القائم، أو جديد. يتطلب إذناً ممنوحاً. الناتج جسم طلب الحفظ على الخادم */
export async function subscribeBrowser(publicKey: string) {
  await navigator.serviceWorker.register('/sw.js')
  const { pushManager } = await navigator.serviceWorker.ready
  const key = urlBase64ToUint8Array(publicKey)
  let sub = await pushManager.getSubscription()
  if (!sub || !sameKey(sub, key)) {
    await sub?.unsubscribe()
    sub = await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key })
  }
  const { endpoint, keys } = sub.toJSON()
  return { endpoint, keys }
}

export async function currentSubscription(): Promise<PushSubscription | null> {
  if (!('serviceWorker' in navigator)) return null
  const registration = await navigator.serviceWorker.getRegistration('/')
  return (await registration?.pushManager.getSubscription()) ?? null
}
