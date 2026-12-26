<script setup lang="ts">
/** عدّاد صغير على عنصر قائمة؛ يغيب عند الصفر. `label` لقارئ الشاشة بعد الرقم */
withDefaults(defineProps<{ count?: number; label: string }>(), { count: 0 })
</script>

<template>
  <Transition name="pop">
    <span
      v-if="count > 0"
      class="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-red-800 px-1.5 text-[13px] leading-none font-bold text-white tabular-nums"
    >
      {{ count > 99 ? '99+' : count }}<span class="sr-only">&nbsp;{{ label }}</span>
    </span>
  </Transition>
</template>
