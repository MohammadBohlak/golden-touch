<script setup lang="ts">
import type { PortalMe } from '~/types/api'

definePageMeta({ layout: 'portal', title: 'حسابي' })

const portal = usePortal()
const { me, view, shopName, enabled, located, stale, errorMessage, loading } = portal
let leaving = false
const toast = useToast()
const { confirm } = useConfirm()

const whatsapp = computed(() => (me.value ? approvalRequestLink(me.value, shopName.value) : null))

function onSent(next: PortalMe) {
  portal.accept(next)
}

// بلا جلسة: خرج، أو انتهت، أو وصل من رابط قديم
watch(view, (now, before) => {
  if (now !== 'form' && now !== 'closed') return
  if (before !== 'loading' && !leaving) toast.info('انتهت الجلسة، سجّل الدخول مجدداً')
  void navigateTo('/login', { replace: true })
})

async function leave() {
  const agreed = await confirm({
    title: 'الخروج من هذا الجهاز؟',
    message: 'لن تصلك إشعارات عليه. وتعود متى شئت برقم هاتفك وكلمة المرور.',
    confirmLabel: 'خروج',
    cancelLabel: 'البقاء',
    tone: 'danger',
  })
  if (!agreed) return
  leaving = true
  try {
    await portal.logout()
  } catch (error) {
    leaving = false
    toast.error(toApiError(error).message)
  }
}
</script>

<template>
  <div class="rounded-3xl bg-surface p-6 shadow-float sm:p-8">
    <FadeTransition @after-enter="focusHeading">
      <LoadingState
        v-if="view === 'loading' || view === 'form' || view === 'closed'"
        key="loading"
        variant="spinner"
      />

      <ErrorState
        v-else-if="view === 'error'"
        key="error"
        :message="errorMessage"
        :retrying="loading"
        @retry="portal.reload"
      />

      <PortalBooking
        v-else-if="view === 'approved' && me"
        key="approved"
        :name="me.name"
        :located="located"
        @leave="leave"
        @outdated="portal.reload"
      />

      <div v-else :key="view" class="flex flex-col gap-5">
        <PortalStatus v-if="view === 'pending'" icon="hourglass" title="طلبك قيد المراجعة">
          تظهر النتيجة هنا تلقائياً.
        </PortalStatus>
        <PortalStatus
          v-else-if="view === 'rejected'"
          icon="x"
          tone="danger"
          title="لم يُقبل طلبك"
        />
        <PortalStatus v-else icon="ban" tone="danger" title="أُوقف حسابك">
          تواصل مع الصالون لمعرفة السبب.
        </PortalStatus>

        <template v-if="view === 'rejected' && me">
          <div class="rounded-2xl border border-red-800/50 bg-danger-soft p-4">
            <p class="text-sm font-bold text-red-800">سبب الرفض</p>
            <p class="mt-1 leading-relaxed font-semibold wrap-anywhere">{{ me.rejectReason }}</p>
          </div>
          <PortalRegistrationForm
            v-if="enabled"
            :previous="me"
            @sent="onSent"
            @outdated="portal.reload"
          />
          <p v-else class="text-center text-[15px] text-fg-muted">
            التسجيل متوقف حالياً، تواصل مع الصالون.
          </p>
        </template>

        <template v-else-if="me">
          <AppButton
            v-if="whatsapp"
            :href="whatsapp"
            target="_blank"
            rel="noopener"
            variant="success"
            size="lg"
            icon="message"
            block
          >
            اطلب القبول عبر واتساب
          </AppButton>
          <PortalPush v-if="view === 'pending'" about="result" />
          <PortalLocationLink v-if="view === 'pending'" :located="located" />
          <dl class="divide-y divide-line rounded-2xl border border-line px-4">
            <div class="flex items-center justify-between gap-4 py-3">
              <dt class="text-sm text-fg-muted">الاسم</dt>
              <dd class="min-w-0 font-bold wrap-anywhere">{{ me.name }}</dd>
            </div>
            <div class="flex items-center justify-between gap-4 py-3">
              <dt class="text-sm text-fg-muted">رقم الهاتف</dt>
              <dd dir="ltr" class="font-bold tabular-nums">{{ me.phone }}</dd>
            </div>
          </dl>
        </template>

        <ExpandTransition>
          <p
            v-if="stale"
            role="status"
            class="flex items-center justify-center gap-1.5 text-sm font-semibold text-red-800"
          >
            <AppIcon name="alert" :size="16" />
            تعذّر تحديث الحالة، نعيد المحاولة
          </p>
        </ExpandTransition>

        <AppButton variant="ghost" icon="logout" class="self-center" @click="leave">
          الخروج من هذا الجهاز
        </AppButton>
      </div>
    </FadeTransition>
  </div>
</template>
