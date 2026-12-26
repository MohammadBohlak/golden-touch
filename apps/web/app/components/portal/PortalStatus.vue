<script setup lang="ts">
import type { IconName } from '~/utils/icons'

/** رأس شاشة الحالة: أيقونة وعنوان وسطر واحد — الحالة تُقرأ من الشكل والنص لا من اللون */
const props = withDefaults(
  defineProps<{ icon: IconName; title: string; tone?: 'neutral' | 'success' | 'danger' }>(),
  { tone: 'neutral' },
)

const tones = {
  neutral: 'bg-gold-100 text-gold-800',
  success: 'bg-success-soft text-green-800',
  danger: 'bg-danger-soft text-red-800',
}
</script>

<template>
  <div class="flex flex-col items-center gap-3 text-center">
    <span :class="cn('grid size-16 place-items-center rounded-full', tones[props.tone])">
      <AppIcon :name="icon" :size="32" />
    </span>
    <div>
      <h1 tabindex="-1" class="text-xl font-extrabold outline-none">{{ title }}</h1>
      <p v-if="$slots.default" class="mt-1 text-[15px] leading-relaxed text-fg-muted">
        <slot />
      </p>
    </div>
  </div>
</template>
