import type { PushPublicKey } from '~/types/api'
import { browserPushSupport, currentSubscription, subscribeBrowser } from '~/utils/push-browser'

/**
 * الزبون فعّل الإشعارات على هذا الجهاز. إذن المتصفح وحده لا يكفي دليلاً: قد يكون ممنوحاً
 * لحساب الطاقم على الجهاز نفسه.
 */
const CHOICE_KEY = 'gt-portal-push'

function readChoice(): boolean {
  try {
    return localStorage.getItem(CHOICE_KEY) === '1'
  } catch {
    return false
  }
}

function saveChoice(on: boolean): void {
  try {
    if (on) localStorage.setItem(CHOICE_KEY, '1')
    else localStorage.removeItem(CHOICE_KEY)
  } catch {
    // تخزين محظور: يبقى الاشتراك على الخادم، ويعود الزر عند الفتح التالي
  }
}

/** عند الخروج من البوابة. الخادم حذف الاشتراك؛ واشتراك المتصفح يبقى لأن حساب الطاقم قد يستعمله */
export const forgetPortalPush = () => saveChoice(false)

/** رفض المتصفح نفسه (DOMException) ليس خطأ شبكة ولا إلغاء طلب، فله رسالته */
const messageOf = (error: unknown, fallback: string) =>
  error instanceof DOMException ? fallback : toApiError(error).message

/** hidden: المتصفح لا يدعمها (ومنه Safari العادي على iPhone)، أو الخادم بلا مفاتيح، أو تعذّر الجلب */
export type PortalPushState = 'hidden' | 'off' | 'on' | 'denied'

/**
 * إشعار الزبون بنتيجة طلبه ثم بتغيّر مواعيده: اشتراك واحد وخيار واحد، فمن فعّله قبل القبول يبقى مفعّلاً.
 * إضافة: كل ما فيه يظهر في الصفحة دونه.
 */
export function usePortalPush() {
  const { $api } = useNuxtApp()
  const toast = useToast()
  const state = ref<PortalPushState>('hidden')
  const busy = ref(false)
  let publicKey = ''

  async function register(): Promise<void> {
    const body = await subscribeBrowser(publicKey)
    await $api('/portal/push/subscriptions', { method: 'POST', body })
  }

  onMounted(async () => {
    if (browserPushSupport() !== 'ok') return
    if (Notification.permission === 'denied') {
      state.value = 'denied'
      return
    }
    try {
      // قبل ظهور الزر: iPhone يشترط أن يكون طلب الإذن أول ما يلي النقرة
      publicKey = (await $api<PushPublicKey>('/portal/push/public-key')).publicKey
      const chosen = readChoice() && Notification.permission === 'granted'
      // يعيد اشتراكاً ضاع (خروج حساب الطاقم على الجهاز نفسه، تغيّر المفتاح)
      if (chosen) await register()
      state.value = chosen ? 'on' : 'off'
    } catch {
      // إضافة لا يُعرض فشلها؛ وإن وصل المفتاح يبقى الزر متاحاً
      if (publicKey) state.value = 'off'
    }
  })

  async function enable(): Promise<void> {
    busy.value = true
    try {
      const permission = await Notification.requestPermission()
      if (permission !== 'granted') {
        if (permission === 'denied') state.value = 'denied'
        return
      }
      await register()
      saveChoice(true)
      state.value = 'on'
    } catch (error) {
      toast.error(messageOf(error, 'تعذّر تفعيل الإشعار'))
    } finally {
      busy.value = false
    }
  }

  async function disable(): Promise<void> {
    busy.value = true
    try {
      const sub = await currentSubscription()
      if (sub) {
        await $api('/portal/push/subscriptions', {
          method: 'DELETE',
          body: { endpoint: sub.endpoint },
        })
      }
      saveChoice(false)
      state.value = 'off'
    } catch (error) {
      toast.error(messageOf(error, 'تعذّر إيقاف الإشعار'))
    } finally {
      busy.value = false
    }
  }

  return { state, busy, enable, disable }
}
