import type { PortalInfo, PortalMe } from '~/types/api'

/**
 * حالة بوابة الزبون لصفحة /book. تُجلب **على المتصفح وحده**: طلبات SSR تصل الـ API كلها بعنوان
 * واحد، فزوار الصفحة العامة قد يستهلكون حدّ الطلبات على الطاقم.
 */
export function usePortal() {
  const { $api } = useNuxtApp()

  const info = useApiState((signal) => $api<PortalInfo>('/portal/info', { signal }), {
    immediate: true,
  })
  const session = useApiState(
    async (signal): Promise<{ me: PortalMe | null }> => {
      try {
        return { me: await $api<PortalMe>('/portal/me', { signal }) }
      } catch (error) {
        // لا طلب على هذا الجهاز، أو أُبطلت جلسته: حالة عادية لا خطأ
        if (toApiError(error).status === 401) return { me: null }
        throw error
      }
    },
    { immediate: true },
  )

  const me = computed(() => session.data.value?.me ?? null)
  const view = computed(() =>
    portalView({
      session: session.data.value,
      info: info.data.value,
      failed: Boolean(session.error.value || info.error.value),
    }),
  )

  /** نتيجة إرسال أو خروج: أحدث من أي تحديث دوري جارٍ، فيُلغى كي لا يكتب فوقها */
  function accept(next: PortalMe | null): void {
    session.abort()
    session.error.value = null
    session.data.value = { me: next }
  }

  function reload(): void {
    void session.refresh()
    void info.refresh()
  }

  async function logout(): Promise<void> {
    try {
      await $api('/portal/logout', { method: 'POST' })
    } catch (error) {
      if (toApiError(error).status !== 401) throw error
    }
    forgetPortalPush()
    accept(null)
    void info.refresh()
  }

  const visible = () => document.visibilityState === 'visible'
  const onVisible = () => {
    if (visible()) reload()
  }
  let timer: ReturnType<typeof setInterval> | undefined
  onMounted(() => {
    // العودة إلى الصفحة (من واتساب مثلاً) تحدّث الحالة فوراً
    document.addEventListener('visibilitychange', onVisible)
    timer = setInterval(() => {
      if (visible() && me.value?.status === 'PENDING' && !session.loading.value) {
        void session.refresh()
      }
    }, PORTAL_POLL_MS)
  })
  onBeforeUnmount(() => {
    clearInterval(timer)
    document.removeEventListener('visibilitychange', onVisible)
  })

  return {
    me,
    view,
    shopName: computed(() => info.data.value?.shopName ?? 'Golden Touch'),
    enabled: computed(() => info.data.value?.enabled ?? false),
    /** حدّد المدير موقع الصالون، فيظهر زره */
    located: computed(() => Boolean(info.data.value?.location)),
    /** فشل آخر تحديث والحالة السابقة ما زالت معروضة */
    stale: computed(() => Boolean(session.error.value && me.value)),
    errorMessage: computed(() => session.errorMessage.value || info.errorMessage.value),
    loading: computed(() => session.loading.value || info.loading.value),
    accept,
    reload,
    logout,
  }
}
