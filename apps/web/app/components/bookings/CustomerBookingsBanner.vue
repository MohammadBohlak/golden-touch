<script setup lang="ts">
import type { Booking, NewStaffEvents } from '~/types/api'

/**
 * ما حجزه الزبائن أو ألغوه بأنفسهم ولم يره هذا الموظف. لا يعتمد على إشعار الهاتف.
 * «تمت الرؤية» لا تظهر قبل عرض كل الصفوف: لا يُعلَّم مقروءاً ما لم يُعرض.
 */
const props = defineProps<{ events: NewStaffEvents | null; timezone: string; busy: boolean }>()
defineEmits<{ open: [booking: Booking]; seen: [] }>()

/** عدد الصفوف الظاهرة قبل «عرض الكل» */
const PREVIEW = 3

const expanded = ref(false)
const listId = useId()

const rows = computed(() => customerActivity(props.events))
const title = computed(() =>
  activityTitle(rows.value, (props.events?.total ?? 0) > (props.events?.items.length ?? 0)),
)
const allShown = computed(() => expanded.value || rows.value.length <= PREVIEW)
watch(
  () => rows.value.length,
  (length) => {
    if (!length) expanded.value = false
  },
)
</script>

<template>
  <ExpandTransition>
    <section
      v-if="rows.length"
      aria-labelledby="customer-bookings-title"
      class="rounded-3xl border border-blue-300 bg-info-soft p-4"
    >
      <div class="flex items-center gap-3">
        <span class="grid size-10 shrink-0 place-items-center rounded-xl bg-white text-info">
          <AppIcon name="bell" />
        </span>
        <h2 id="customer-bookings-title" role="status" class="min-w-0 flex-1 font-extrabold">
          {{ title }}
        </h2>
      </div>
      <ul :id="listId" class="mt-3 -mb-2 flex flex-col">
        <li v-for="({ booking, cancelled }, index) in rows" :key="booking.id">
          <Collapse :open="index < PREVIEW || expanded" inner-class="-mx-1 px-1">
            <div class="pb-2">
              <button
                type="button"
                class="flex w-full items-center gap-3 rounded-2xl bg-surface p-3 text-start shadow-card hover:shadow-float"
                @click="$emit('open', booking)"
              >
                <span class="min-w-0 flex-1">
                  <span class="block font-bold wrap-anywhere"
                    >{{ booking.customer.name }} · {{ booking.serviceName }}</span
                  >
                  <span class="block text-sm text-fg-muted">{{
                    dayTimeLabel(booking.startAt, timezone)
                  }}</span>
                </span>
                <AppBadge v-if="cancelled" tone="danger" icon="ban">ألغاه</AppBadge>
                <AppBadge v-else tone="info" icon="calendar-plus">جديد</AppBadge>
                <AppIcon name="chevron-right" :size="16" class="shrink-0 text-fg-muted" />
              </button>
            </div>
          </Collapse>
        </li>
      </ul>
      <FadeTransition>
        <AppButton
          v-if="allShown"
          key="seen"
          variant="secondary"
          icon="check"
          block
          class="mt-2 border-fg-subtle"
          :loading="busy"
          @click="$emit('seen')"
        >
          تمت الرؤية
        </AppButton>
        <AppButton
          v-else
          key="all"
          variant="secondary"
          icon="chevron-down"
          block
          class="mt-2 border-fg-subtle"
          :aria-expanded="false"
          :aria-controls="listId"
          @click="expanded = true"
        >
          عرض الكل ({{ rows.length }})
        </AppButton>
      </FadeTransition>
    </section>
  </ExpandTransition>
</template>
