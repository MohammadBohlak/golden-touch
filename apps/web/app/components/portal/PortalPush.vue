<script setup lang="ts">
/** زر إشعارات الزبون: بنتيجة طلبه وهو ينتظر، وبتغيّر مواعيده بعد القبول. يغيب كلياً حيث لا يعمل */
const props = defineProps<{ about: 'result' | 'bookings' }>()

const TEXTS = {
  result: { offer: 'نبّهني عند صدور النتيجة', on: 'سيصلك إشعار بالنتيجة' },
  bookings: { offer: 'نبّهني إن تغيّر موعدي', on: 'سيصلك إشعار إن تغيّر موعدك' },
}
const text = computed(() => TEXTS[props.about])
const { state, busy, enable, disable } = usePortalPush()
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
          <div v-else-if="state === 'on'" key="on" class="flex items-center justify-between gap-3">
            <p role="status" class="flex items-center gap-2 text-[15px] font-semibold">
              <AppIcon name="check-circle" :size="20" class="shrink-0 text-green-800" />
              {{ text.on }}
            </p>
            <AppButton variant="secondary" class="border-fg-subtle" :loading="busy" @click="disable"
              >إيقاف</AppButton
            >
          </div>
          <p v-else key="denied" role="status" class="text-center text-[15px] text-fg-muted">
            الإشعارات محظورة في إعدادات المتصفح.
          </p>
        </FadeTransition>
      </AutoHeight>
    </div>
  </ExpandTransition>
</template>
