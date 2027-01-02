/** إبقاء الشاشة مضاءة والشرط قائم (متابعة الطريق). المتصفح يفكّه عند إخفاء الصفحة فيُطلب من جديد */
export function useWakeLock(active: () => boolean) {
  let lock: WakeLockSentinel | null = null

  async function sync() {
    if (!active()) {
      void lock?.release().catch(() => {})
      lock = null
      return
    }
    if (document.visibilityState !== 'visible' || (lock && !lock.released)) return
    try {
      const acquired = await navigator.wakeLock?.request('screen')
      lock = acquired ?? null
      if (!active()) void sync()
    } catch {
      // توفير الطاقة يرفضه: إضافة لا يُعرض فشلها
    }
  }

  watch(active, () => void sync())
  onMounted(() => document.addEventListener('visibilitychange', sync))
  onBeforeUnmount(() => {
    document.removeEventListener('visibilitychange', sync)
    void lock?.release().catch(() => {})
  })
}
