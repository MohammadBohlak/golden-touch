<script setup lang="ts">
// ملاحظة: الجذر يجب أن يبقى عنصراً واحداً بلا تعليقات (شرط layoutTransition).
// overflow-x-clip: إزاحة الصفحات أثناء الانتقال لا تُظهر شريط تمرير أفقي، وclip لا يكسر sticky.
const route = useRoute()
const settings = useSettingsStore()
const { can } = useAuth()
const push = usePush()
const { refresh: refreshPending } = usePendingRegistrations()

// شارة طلبات التسجيل: كل دقيقة والتطبيق ظاهر، وفور العودة إليه
let pendingTimer: ReturnType<typeof setInterval> | undefined
const pollPending = () => {
  if (document.visibilityState === 'visible') void refreshPending()
}

// الإعدادات (المنطقة الزمنية + الدوام) تلزم كل الصفحات — تُحمّل مرة واحدة
onMounted(() => {
  settings.ensure().catch(() => {})
  // إشعارات المواعيد: تجديد الاشتراك (lastSeenAt) أو إعادته إن ضاع، عند كل فتح للتطبيق
  if (can('notifications.receive')) void push.init()
  void refreshPending()
  if (can('registrations.review')) {
    pendingTimer = setInterval(pollPending, 60_000)
    document.addEventListener('visibilitychange', pollPending)
  }
})
onBeforeUnmount(() => {
  clearInterval(pendingTimer)
  document.removeEventListener('visibilitychange', pollPending)
})

// وصل إشعار طلب تسجيل والتطبيق مفتوح: الشارة تتحدّث فوراً
usePushMessages('registrations', () => void refreshPending())

useHead({ title: () => (route.meta.title as string | undefined) ?? 'الجدول' })
</script>

<template>
  <div class="min-h-dvh overflow-x-clip lg:ps-64">
    <a
      href="#main"
      class="sr-only z-[70] rounded-lg bg-ink-950 px-4 py-2 text-white focus:not-sr-only focus:fixed focus:start-3 focus:top-3"
    >
      تخطَّ إلى المحتوى
    </a>

    <AppSidebar class="hidden lg:flex" />
    <AppHeader class="lg:hidden" />

    <main
      id="main"
      tabindex="-1"
      class="mx-auto w-full max-w-5xl px-4 pt-5 pb-[calc(6.5rem+env(safe-area-inset-bottom))] outline-none lg:px-8 lg:pt-8 lg:pb-12"
    >
      <slot />
    </main>

    <BottomNav class="lg:hidden" />
    <ToastViewport />
    <ConfirmDialog />
  </div>
</template>
