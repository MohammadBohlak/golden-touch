/**
 * وصل إشعار والتطبيق مفتوح: `sw.js` يرسل وسمه إلى النوافذ فتتحدّث الصفحة فوراً بدل انتظار دورتها.
 * @param tagPrefix بداية وسم الإشعار التي تعني هذه الصفحة
 */
export function usePushMessages(tagPrefix: string, onPush: () => void) {
  const listener = (event: MessageEvent) => {
    const data = event.data as { type?: unknown; tag?: unknown } | null
    if (data?.type !== 'push' || typeof data.tag !== 'string') return
    if (data.tag.startsWith(tagPrefix)) onPush()
  }
  // غائب على http خارج هذا الجهاز وفي متصفحات قديمة: يبقى التحديث الدوري
  onMounted(() => navigator.serviceWorker?.addEventListener('message', listener))
  onBeforeUnmount(() => navigator.serviceWorker?.removeEventListener('message', listener))
}
