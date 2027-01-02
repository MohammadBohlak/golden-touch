import type { PortalNotification, PortalNotifications } from '~/types/api'
import { toApiError } from '~/utils/handle-error'

/** تعليم جارٍ: الجرس ينتظره، وإلا جلب العدد قبل أن يُحسب المقروء للتو */
let marking: Promise<unknown> = Promise.resolve()

/** عند الوصول والعودة إلى الصفحة، وكل دقيقة وهي ظاهرة، وفور وصول إشعار */
function useInboxRefresh(refresh: () => void): void {
  const visible = () => document.visibilityState === 'visible'
  const onVisible = () => {
    if (visible()) refresh()
  }
  let timer: ReturnType<typeof setInterval> | undefined
  onMounted(() => {
    refresh()
    document.addEventListener('visibilitychange', onVisible)
    timer = setInterval(onVisible, INBOX_POLL_MS)
  })
  onBeforeUnmount(() => {
    clearInterval(timer)
    document.removeEventListener('visibilitychange', onVisible)
  })
  for (const tag of INBOX_TAGS) usePushMessages(tag, refresh)
}

const useUnreadCount = () => useState('portal-unread', () => 0)

/** عدد الجرس. إضافة: فشله يُبقي آخر قيمة، وانتهاء الجلسة تكشفه الصفحة نفسها */
export function usePortalUnread() {
  const { $api } = useNuxtApp()
  const count = useUnreadCount()
  let latest = 0
  useInboxRefresh(async () => {
    const request = ++latest
    await marking
    try {
      const { unread } = await $api<{ unread: number }>('/portal/notifications/unread-count')
      if (request === latest) count.value = unread
    } catch {
      // المحاولة التالية بعد دقيقة
    }
  })
  return count
}

/**
 * صفحة إشعارات الزبون. التعليم يظهر فوراً ويُراجَع إن فشل.
 * @param onEnded انتهت الجلسة أو أُوقف الوصول
 */
export function usePortalInbox(onEnded: () => void) {
  const { $api } = useNuxtApp()
  const toast = useToast()
  const count = useUnreadCount()
  const loadingOlder = ref(false)
  const markingAll = ref(false)
  let inFlight = 0
  let marks = 0

  const list = useApiState(
    async (signal): Promise<PortalNotifications> =>
      withFreshPage(
        list.data.value,
        await $api<PortalNotifications>('/portal/notifications', { signal }),
      ),
    { onError: (error) => failureTarget(error) === 'session' && onEnded() },
  )
  const { data } = list
  watch(data, (value) => {
    if (value) count.value = value.unread
  })

  // تحديث يُحسب على الخادم قبل وصول التعليم إليه يعيد المقروء جديداً
  useInboxRefresh(() => {
    if (!inFlight && !loadingOlder.value) void list.refresh()
  })

  function fail(error: unknown): void {
    const failure = toApiError(error)
    if (failureTarget(failure) === 'session') onEnded()
    else toast.error(failure.message)
  }

  async function mark(ids: string[], unread: number, send: () => Promise<{ unread: number }>) {
    if (!data.value) return
    const marked = data.value.unread - unread
    list.abort()
    data.value = withRead(data.value, ids, true, unread)
    inFlight++
    marks++
    // بالتتابع: عدد آخر رد يشمل ما قبله
    const request = marking.then(send)
    marking = request.catch(() => {})
    try {
      const result = await request
      if (inFlight === 1 && data.value) data.value = { ...data.value, unread: result.unread }
    } catch (error) {
      // سُحب الإشعار بعد عرضه: لا شيء يُعاد، والقائمة تُجلب من جديد
      if (toApiError(error).status === 404) return void list.refresh()
      if (data.value) {
        data.value = withRead(data.value, ids, false, data.value.unread + marked)
      }
      fail(error)
    } finally {
      inFlight--
    }
  }

  async function markRead(item: PortalNotification): Promise<void> {
    if (item.read || !data.value) return
    await mark([item.id], data.value.unread - 1, () =>
      $api<{ unread: number }>(`/portal/notifications/${item.id}/read`, { method: 'POST' }),
    )
  }

  /** حتى أحدث ما يراه: ما وصل بعده يبقى غير مقروء */
  async function markAllRead(): Promise<void> {
    const newest = data.value?.items[0]
    if (!newest || markingAll.value) return
    markingAll.value = true
    const ids = data.value!.items.filter((item) => !item.read).map((item) => item.id)
    await mark(ids, 0, () =>
      $api<{ unread: number }>('/portal/notifications/read-all', {
        method: 'POST',
        body: { upTo: newest.createdAt },
      }),
    )
    markingAll.value = false
  }

  async function loadOlder(): Promise<void> {
    if (!data.value?.next || loadingOlder.value) return
    list.abort()
    loadingOlder.value = true
    const marksBefore = marks
    try {
      const page = await $api<PortalNotifications>('/portal/notifications', {
        query: { before: data.value.next },
      })
      if (!data.value) return
      // عُلِّم شيء أثناء الجلب: عدد الرد سابق له
      const unread = marks === marksBefore ? page.unread : data.value.unread
      data.value = withOlderPage(data.value, { ...page, unread })
    } catch (error) {
      fail(error)
    } finally {
      loadingOlder.value = false
    }
  }

  return { list, loadingOlder, markingAll, markRead, markAllRead, loadOlder }
}
