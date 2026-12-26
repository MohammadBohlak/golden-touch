<script setup lang="ts">
import type { RegistrationItem } from '~/types/api'

/** طلب تسجيل: معلّق بأزرار القرار، أو مراجَع بنتيجته */
const props = defineProps<{ item: RegistrationItem; today: string; timezone: string }>()
defineEmits<{ approve: []; reject: []; revoke: [] }>()

const pending = computed(() => props.item.status === 'PENDING')
const status = computed(() => REGISTRATION_STATUS[props.item.status])

const moment = (iso: string) =>
  `${relativeDayLabel(dateInTz(iso, props.timezone), props.today)} · ${formatTime(iso, props.timezone)}`
</script>

<template>
  <article
    class="flex h-full flex-col gap-3 rounded-2xl border border-line bg-surface p-4 shadow-card"
  >
    <header class="flex items-start gap-3">
      <div class="min-w-0 flex-1">
        <h2 class="text-lg leading-snug font-bold wrap-anywhere">{{ item.name }}</h2>
        <p class="flex items-center gap-1.5 text-sm text-fg-muted">
          <AppIcon name="clock" :size="14" />
          {{ moment(pending || !item.reviewedAt ? item.requestedAt : item.reviewedAt) }}
          <template v-if="!pending && item.reviewedBy">· {{ item.reviewedBy.name }}</template>
        </p>
      </div>
      <AppBadge v-if="!pending" :tone="status.tone" :icon="status.icon">{{
        status.label
      }}</AppBadge>
    </header>

    <a
      :href="`tel:${item.phone}`"
      class="-my-1.5 flex min-h-11 items-center gap-2 self-start rounded-lg font-bold hover:text-gold-800"
      :aria-label="`اتصال بـ ${item.name} على ${item.phone}`"
    >
      <AppIcon name="phone" :size="18" class="text-gold-800" />
      <span dir="ltr" class="tabular-nums">{{ item.phone }}</span>
    </a>

    <p
      v-if="pending && item.matches.length"
      class="flex items-start gap-2 rounded-xl bg-warning-soft p-3 text-sm font-semibold text-amber-900"
    >
      <AppIcon name="alert" :size="18" class="mt-0.5" />
      <span class="min-w-0 wrap-anywhere">الهاتف مسجّل باسم {{ ownerNames(item.matches) }}</span>
    </p>

    <p v-if="item.rejectReason && item.status !== 'APPROVED'" class="text-sm wrap-anywhere">
      <strong>{{ pending ? 'رُفض سابقاً:' : 'السبب:' }}</strong> {{ item.rejectReason }}
    </p>

    <NuxtLink
      v-if="!pending && item.customer"
      :to="`/customers/${item.customer.id}`"
      class="-my-1.5 flex min-h-11 items-center gap-2 self-start rounded-lg text-sm font-semibold hover:text-gold-800"
    >
      <AppIcon name="user" :size="18" class="text-gold-800" />
      <span class="min-w-0 wrap-anywhere">الزبون: {{ item.customer.name }}</span>
      <AppIcon name="chevron-right" :size="16" />
    </NuxtLink>

    <div v-if="pending" class="mt-auto grid grid-cols-2 gap-2">
      <AppButton icon="check" @click="$emit('approve')">قبول</AppButton>
      <AppButton variant="secondary" icon="x" @click="$emit('reject')">رفض</AppButton>
    </div>
    <AppButton
      v-else-if="item.status === 'APPROVED'"
      variant="secondary"
      icon="ban"
      class="mt-auto"
      @click="$emit('revoke')"
    >
      إيقاف الوصول
    </AppButton>
  </article>
</template>
