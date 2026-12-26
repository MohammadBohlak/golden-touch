<script setup lang="ts">
/** الخدمة واليوم والوقت: في التأكيد وفي «تم الحجز». اليوم تاريخه الفعلي ولو تبع الوقتُ دوامَ أمس */
const props = defineProps<{
  serviceName: string
  startAt: string
  durationMinutes: number
  timezone: string
}>()

const rows = computed(() => [
  { label: 'الخدمة', value: props.serviceName },
  { label: 'اليوم', value: formatDateLong(dateInTz(props.startAt, props.timezone)) },
  { label: 'الوقت', value: formatTime(props.startAt, props.timezone) },
  { label: 'المدة', value: formatDuration(props.durationMinutes) },
])
</script>

<template>
  <dl class="divide-y divide-line rounded-2xl border border-line px-4">
    <div v-for="row in rows" :key="row.label" class="flex items-center justify-between gap-4 py-3">
      <dt class="text-sm text-fg-muted">{{ row.label }}</dt>
      <dd class="min-w-0 font-bold wrap-anywhere">{{ row.value }}</dd>
    </div>
  </dl>
</template>
