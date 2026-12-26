<script setup lang="ts">
import type { PortalAvailability, PortalDay } from '~/types/api'

/**
 * الخطوة الثانية: اليوم والوقت، ومعهما «أقرب موعد متاح». لا يعرض المحجوز ولا يقبل وقتاً من خارج
 * القائمة، بخلاف SlotPicker الخاص بالطاقم. كل الأيام في رد واحد فالتنقّل بينها فوري.
 */
const props = defineProps<{
  times: PortalAvailability | null
  day: PortalDay | null
  selected: string | null
  timezone: string
  error: string
  loading: boolean
}>()
const emit = defineEmits<{ day: [date: string]; pick: [time: string]; retry: [] }>()

const DAY_NOTE = { open: '', closed: 'عطلة', full: 'ممتلئ' } as const

const today = computed(() => todayInTz(props.timezone))
const days = computed(() =>
  (props.times?.days ?? []).map((d) => {
    const note = DAY_NOTE[dayState(d)]
    return {
      date: d.date,
      name: d.date === today.value ? 'اليوم' : WEEKDAY_SHORT[weekdayOf(d.date)],
      number: dayOfMonth(d.date),
      note,
      label: `${formatDateLong(d.date)}${note && `، ${note}`}`,
    }
  }),
)
const nearest = computed(() => activeDay(props.times?.days ?? [], null)?.times[0] ?? null)
const groups = computed(() => (props.day ? groupTimes(props.day, props.timezone) : []))
</script>

<template>
  <FadeTransition>
    <ErrorState
      v-if="error"
      key="error"
      :message="error"
      :retrying="loading"
      @retry="emit('retry')"
    />
    <LoadingState v-else-if="!times" key="loading" variant="spinner" label="جارٍ تحميل الأوقات…" />
    <EmptyState
      v-else-if="!day || !nearest"
      key="none"
      icon="calendar"
      title="لا أوقات متاحة حالياً"
      description="تواصل مع الصالون لإيجاد موعد."
    />
    <div v-else key="times" class="flex flex-col gap-5">
      <button
        type="button"
        class="flex min-h-16 items-center gap-3 rounded-2xl bg-gold-300 px-4 py-2.5 text-start text-ink-950 hover:bg-gold-400 active:scale-[0.98]"
        @click="emit('pick', nearest)"
      >
        <AppIcon name="clock" :size="22" class="shrink-0" />
        <span class="flex-1">
          <span class="block text-sm font-semibold">أقرب موعد متاح</span>
          <span class="block font-extrabold">{{ dayTimeLabel(nearest, timezone) }}</span>
        </span>
        <AppIcon name="chevron-right" :size="20" class="shrink-0" />
      </button>

      <div role="group" aria-label="اليوم" class="grid grid-cols-5 gap-1 min-[360px]:gap-1.5">
        <button
          v-for="d in days"
          :key="d.date"
          type="button"
          :disabled="Boolean(d.note)"
          :aria-pressed="d.date === day.date"
          :aria-label="d.label"
          :class="
            cn(
              'flex h-19 flex-col items-center justify-center rounded-xl border text-[13px] leading-tight font-semibold',
              d.note && 'border-dashed border-line-strong text-fg-muted',
              !d.note && d.date !== day.date && 'border-fg-subtle hover:border-ink-950',
              d.date === day.date && 'border-ink-950 bg-ink-950 text-white',
            )
          "
          @click="emit('day', d.date)"
        >
          <span>{{ d.name }}</span>
          <span class="text-lg leading-snug font-extrabold tabular-nums">{{ d.number }}</span>
          <span class="grid h-4 place-items-center">
            <AppIcon v-if="d.date === day.date" name="check" :size="14" :stroke-width="3" />
            <template v-else>{{ d.note }}</template>
          </span>
        </button>
      </div>

      <AutoHeight>
        <Transition name="fade" mode="out-in">
          <section :key="day.date" :aria-label="formatDateLong(day.date)">
            <h2 class="mb-3 font-extrabold">{{ formatDateLong(day.date) }}</h2>
            <div class="flex flex-col gap-4">
              <div v-for="group in groups" :key="group.label">
                <h3 class="mb-2 text-sm font-bold text-fg-muted">{{ group.label }}</h3>
                <ListTransition class="relative grid grid-cols-4 gap-2">
                  <button
                    v-for="time in group.times"
                    :key="time"
                    type="button"
                    :aria-pressed="time === selected"
                    :aria-label="formatTime(time, timezone)"
                    :class="
                      cn(
                        'flex h-12 items-center justify-center gap-1 rounded-xl border text-base font-bold tabular-nums active:scale-95',
                        time === selected
                          ? 'border-ink-950 bg-ink-950 text-white'
                          : 'border-fg-subtle hover:border-ink-950',
                      )
                    "
                    @click="emit('pick', time)"
                  >
                    <AppIcon v-if="time === selected" name="check" :size="14" :stroke-width="3" />
                    {{ formatClock(time, timezone) }}
                  </button>
                </ListTransition>
              </div>
            </div>
          </section>
        </Transition>
      </AutoHeight>
    </div>
  </FadeTransition>
</template>
