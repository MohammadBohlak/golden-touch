/**
 * عدد طلبات التسجيل المعلّقة لشارة القائمة — حالة مشتركة، يحدّثها التخطيط دورياً
 * وصفحة الطلبات بعد كل قرار. لمن يملك registrations.review فقط.
 */
export function usePendingRegistrations() {
  const { $api } = useNuxtApp()
  const { has } = usePermission()
  const count = useState('pending-registrations', () => 0)

  async function refresh(): Promise<void> {
    if (!has('registrations.review')) {
      count.value = 0
      return
    }
    try {
      count.value = (await $api<{ count: number }>('/registrations/pending-count')).count
    } catch {
      // شارة ثانوية: تبقى آخر قيمة، والمحاولة التالية بعد دقيقة
    }
  }

  return { count, refresh }
}
