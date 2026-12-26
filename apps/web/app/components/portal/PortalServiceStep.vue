<script setup lang="ts">
import type { PortalService } from '~/types/api'

/** الخطوة الأولى: الخدمة. المحدَّدة مسبقاً تنتقل للأوقات بضغطة واحدة */
defineProps<{ services: PortalService[] | null; error: string; loading: boolean }>()
defineEmits<{ next: []; retry: [] }>()
const model = defineModel<string | null>({ required: true })
</script>

<template>
  <FadeTransition>
    <ErrorState
      v-if="error"
      key="error"
      :message="error"
      :retrying="loading"
      @retry="$emit('retry')"
    />
    <LoadingState v-else-if="!services" key="loading" variant="spinner" />
    <EmptyState
      v-else-if="!services.length"
      key="empty"
      icon="scissors"
      title="لا خدمات متاحة للحجز"
      description="تواصل مع الصالون لحجز موعدك."
    />
    <div v-else key="services" class="flex flex-col gap-4">
      <div role="radiogroup" aria-label="الخدمة" class="flex flex-col gap-2">
        <button
          v-for="service in services"
          :key="service.id"
          type="button"
          role="radio"
          :aria-checked="model === service.id"
          :class="
            cn(
              'flex min-h-14 items-center gap-3 rounded-2xl border-2 px-4 py-2.5 text-start',
              model === service.id
                ? 'border-ink-950 bg-gold-50'
                : 'border-fg-subtle hover:border-ink-950',
            )
          "
          @click="model = service.id"
        >
          <span
            aria-hidden="true"
            :class="
              cn(
                'grid size-6 shrink-0 place-items-center rounded-full border-2',
                model === service.id ? 'border-ink-950 bg-ink-950 text-white' : 'border-fg-subtle',
              )
            "
          >
            <Transition name="pop">
              <AppIcon v-if="model === service.id" name="check" :size="14" :stroke-width="3" />
            </Transition>
          </span>
          <span class="min-w-0 flex-1 font-bold wrap-anywhere">{{ service.name }}</span>
          <span class="shrink-0 text-sm font-semibold text-ink-700">
            {{ formatDuration(service.durationMinutes) }}
          </span>
        </button>
      </div>
      <AppButton size="lg" block icon-end="chevron-right" :disabled="!model" @click="$emit('next')">
        اختيار الوقت
      </AppButton>
    </div>
  </FadeTransition>
</template>
