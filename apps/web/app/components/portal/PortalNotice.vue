<script setup lang="ts">
/** تنبيه داخل خطوات الحجز: لماذا عاد الزبون إلى هنا، أو فشل التأكيد */
defineProps<{ message: string }>()
</script>

<template>
  <ExpandTransition>
    <p
      v-if="message"
      role="alert"
      class="flex items-start gap-2 rounded-xl bg-danger-soft p-3 text-[15px] font-semibold text-red-800"
    >
      <AppIcon name="alert" :size="18" class="mt-0.5 shrink-0" />
      {{ message }}
    </p>
  </ExpandTransition>
</template>
