<script setup lang="ts">
import type { PortalBooking, PortalBookings } from '~/types/api'

/** «مواعيدي»: القادم من مواعيد الزبون، ومنه ما سجّله الصالون، وزر الحجز أو سبب غيابه */
const props = defineProps<{
  name: string
  list: PortalBookings | null
  error: string
  loading: boolean
  cancellingId: string | null
}>()
defineEmits<{ book: []; cancel: [booking: PortalBooking]; retry: [] }>()

const timezone = computed(() => props.list?.timezone ?? DEFAULT_TZ)
/** تسمية نسبية لليومين القادمين بجانب التاريخ الكامل */
const soon = (startAt: string) => {
  const date = dateInTz(startAt, timezone.value)
  const label = relativeDayLabel(date, todayInTz(timezone.value))
  return label === formatDateLong(date) ? '' : label
}
/** جواب «كيف ألغيه؟» لما لا زر له، مرة واحدة لا تحت كل موعد */
const cancelHint = computed(() => {
  const items = props.list?.items ?? []
  if (items.every((b) => b.canCancel)) return ''
  return items.some((b) => b.canCancel)
    ? 'لإلغاء بقية المواعيد تواصل مع الصالون.'
    : 'لإلغاء موعد تواصل مع الصالون.'
})
</script>

<template>
  <div>
    <FadeTransition>
      <ErrorState
        v-if="!list && error"
        key="error"
        :message="error"
        :retrying="loading"
        @retry="$emit('retry')"
      />
      <LoadingState v-else-if="!list" key="loading" variant="spinner" />
      <div v-else key="list" class="flex flex-col gap-4">
        <div class="flex items-start justify-between gap-3">
          <div class="min-w-0">
            <h1 tabindex="-1" class="text-xl font-extrabold outline-none">مواعيدي</h1>
            <p class="text-[15px] wrap-anywhere text-fg-muted">{{ name }}</p>
          </div>
          <PortalBell />
        </div>

        <FadeTransition>
          <p
            v-if="list.blocked"
            key="blocked"
            role="status"
            class="flex items-start gap-2 rounded-2xl bg-warning-soft p-4 text-[15px] font-semibold text-amber-950"
          >
            <AppIcon name="info" :size="20" class="mt-0.5 shrink-0" />
            {{ list.blocked.message }}
          </p>
          <AppButton
            v-else
            key="book"
            size="lg"
            variant="gold"
            icon="calendar-plus"
            block
            @click="$emit('book')"
          >
            احجز موعداً
          </AppButton>
        </FadeTransition>

        <FadeTransition>
          <EmptyState
            v-if="!list.items.length"
            key="empty"
            :icon="list.lastServiceId ? 'calendar' : 'check-circle'"
            :title="list.lastServiceId ? 'لا مواعيد قادمة' : 'تم قبول تسجيلك'"
          />
          <ListTransition v-else key="items" tag="ul" class="relative flex flex-col gap-3">
            <li
              v-for="booking in list.items"
              :key="booking.id"
              class="flex items-center gap-3 rounded-2xl border border-line-strong p-4"
            >
              <div class="min-w-0 flex-1">
                <p class="font-extrabold">
                  <template v-if="soon(booking.startAt)">{{ soon(booking.startAt) }}، </template
                  >{{ formatDateLong(dateInTz(booking.startAt, timezone)) }}
                </p>
                <p class="text-lg font-extrabold tabular-nums">
                  {{ formatTime(booking.startAt, timezone) }}
                </p>
                <p class="text-[15px] wrap-anywhere text-fg-muted">
                  {{ booking.serviceName }} · {{ formatDuration(booking.durationMinutes) }}
                </p>
              </div>
              <AppButton
                v-if="booking.canCancel"
                variant="secondary"
                class="border-fg-subtle"
                :loading="cancellingId === booking.id"
                :disabled="cancellingId !== null"
                :aria-label="`إلغاء موعد ${dayTimeLabel(booking.startAt, timezone)}`"
                @click="$emit('cancel', booking)"
              >
                إلغاء
              </AppButton>
            </li>
          </ListTransition>
        </FadeTransition>

        <ExpandTransition>
          <p v-if="cancelHint" class="text-center text-[15px] text-fg-muted">{{ cancelHint }}</p>
        </ExpandTransition>
      </div>
    </FadeTransition>
  </div>
</template>
