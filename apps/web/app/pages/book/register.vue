<script setup lang="ts">
definePageMeta({ layout: 'portal', title: 'حساب جديد' })
useSeoMeta({ description: 'تسجيل زبائن الصالون' })

const { me, view, shopName, errorMessage, loading, accept, reload } = usePortal()

// أُرسل الطلب، أو لهذا الجهاز حساب داخل أصلاً
watch(me, (value) => {
  if (value) void navigateTo('/book', { replace: true })
})
</script>

<template>
  <div class="rounded-3xl bg-surface p-6 shadow-float sm:p-8">
    <FadeTransition @after-enter="focusHeading">
      <ErrorState
        v-if="view === 'error'"
        key="error"
        :message="errorMessage"
        :retrying="loading"
        @retry="reload"
      />

      <div v-else-if="view === 'closed'" key="closed" class="flex flex-col gap-5">
        <PortalStatus icon="store" title="التسجيل متوقف حالياً">
          تواصل مع الصالون لحجز موعدك.
        </PortalStatus>
        <AppButton to="/login" variant="ghost" class="self-center">تسجيل الدخول</AppButton>
      </div>

      <div v-else-if="view === 'form'" key="form">
        <h1 tabindex="-1" class="text-xl font-extrabold outline-none">
          حساب جديد في <bdi>{{ shopName }}</bdi>
        </h1>
        <p class="mt-1 mb-5 text-[15px] text-fg-muted">يراجع الصالون طلبك وتظهر النتيجة هنا.</p>
        <PortalRegistrationForm @sent="accept" @outdated="reload" />
        <AppButton to="/login" variant="ghost" class="mt-3" block>
          لديك حساب؟ تسجيل الدخول
        </AppButton>
      </div>

      <LoadingState v-else key="loading" variant="spinner" />
    </FadeTransition>
  </div>
</template>
