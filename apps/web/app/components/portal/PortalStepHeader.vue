<script setup lang="ts">
defineProps<{ title: string; number: number; disabled?: boolean }>()
defineEmits<{ back: [] }>()
</script>

<template>
  <div class="flex items-center gap-1">
    <AppButton
      variant="ghost"
      size="icon"
      icon="chevron-left"
      aria-label="رجوع"
      class="-ms-2"
      :disabled="disabled"
      @click="$emit('back')"
    />
    <h1 tabindex="-1" class="flex-1 text-xl font-extrabold outline-none">{{ title }}</h1>
    <span class="text-sm font-semibold text-fg-muted tabular-nums">{{ number }} من 3</span>
  </div>
</template>
