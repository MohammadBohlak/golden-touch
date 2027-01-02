<script setup lang="ts">
/** زر إشعارات الزبون: بنتيجة طلبه وهو ينتظر، وبمواعيده وأخبار الصالون بعد القبول. يغيب حيث لا يعمل. والإيقاف في PortalPushStop */
const props = defineProps<{ about: 'result' | 'bookings' }>()

const TEXTS = {
  result: {
    offer: 'نبّهني عند صدور النتيجة',
    on: 'سيصلك إشعار بالنتيجة',
  },
  bookings: {
    offer: 'نبّهني بمواعيدي وأخبار الصالون',
    on: 'تصلك مواعيدك وأخبار الصالون',
  },
}
const text = computed(() => TEXTS[props.about])
const { state, busy, enable } = usePortalPush()
</script>

<template>
  <ExpandTransition>
    <div v-if="state !== 'hidden'">
      <AutoHeight>
        <FadeTransition>
          <AppButton
            v-if="state === 'off'"
            key="off"
            variant="secondary"
            size="lg"
            icon="bell"
            block
            class="border-fg-subtle"
            :loading="busy"
            @click="enable"
          >
            {{ text.offer }}
          </AppButton>
          <p
            v-else-if="state === 'on'"
            key="on"
            role="status"
            class="flex items-center justify-center gap-2 text-[15px] font-semibold"
          >
            <AppIcon name="check-circle" :size="20" class="shrink-0 text-green-800" />
            {{ text.on }}
          </p>
          <Disclosure v-else-if="state === 'needs-install'" key="install" class="border-fg-subtle">
            <template #summary>
              <AppIcon name="bell" :size="20" class="shrink-0" />
              <span class="font-bold">لتصلك الإشعارات على iPhone</span>
            </template>
            <ol class="list-decimal ps-5 text-[15px] leading-7">
              <li>انقر زر المشاركة في المتصفح.</li>
              <li>اختر «إضافة إلى الشاشة الرئيسية».</li>
              <li>افتح Golden Touch من الأيقونة وسجّل الدخول.</li>
              <li>انقر «{{ text.offer }}».</li>
            </ol>
          </Disclosure>
          <p v-else key="denied" role="status" class="text-center text-[15px] text-fg-muted">
            الإشعارات محظورة في إعدادات المتصفح.
          </p>
        </FadeTransition>
      </AutoHeight>
    </div>
  </ExpandTransition>
</template>
