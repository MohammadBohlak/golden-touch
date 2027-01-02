<script setup lang="ts">
import type { PortalInfo } from '~/types/api'

// عامة بلا دخول (قرار صاحب المشروع): رابط يُرسل لأي شخص
definePageMeta({ layout: 'portal', title: 'موقع الصالون' })

const { $api } = useNuxtApp()
const info = useApiState((signal) => $api<PortalInfo>('/portal/info', { signal }), {
  immediate: true,
})
const { data, errorMessage, loading } = info
const shop = computed(() => data.value?.location ?? null)

const trip = useShopRoute(
  () => shop.value,
  () => Boolean(data.value?.contactEmail),
)
const { mode, position, problem, watching, arrived, coarse, progress, straight, summary } = trip
const active = computed(() => watching.value || arrived.value)

const MODES = [
  { value: 'foot' as const, label: 'مشياً' },
  { value: 'car' as const, label: 'بالسيارة' },
]
</script>

<template>
  <div class="flex flex-col gap-4 rounded-3xl bg-surface p-4 shadow-float sm:p-6">
    <div class="flex items-center gap-1">
      <AppButton
        to="/book"
        variant="ghost"
        size="icon"
        icon="chevron-left"
        aria-label="رجوع"
        class="-ms-2"
      />
      <h1 class="flex-1 text-xl font-extrabold">موقع الصالون</h1>
    </div>

    <FadeTransition>
      <ErrorState
        v-if="!data && errorMessage"
        key="error"
        :message="errorMessage"
        :retrying="loading"
        @retry="info.refresh"
      />
      <LoadingState v-else-if="!data" key="loading" variant="spinner" />
      <EmptyState
        v-else-if="!shop"
        key="empty"
        icon="map-pin"
        title="لم يُحدَّد موقع الصالون بعد"
      />
      <div v-else key="map" class="flex flex-col gap-4">
        <ShopMap
          :shop="shop"
          :visitor="position"
          :path="progress?.ahead ?? null"
          class="h-[48dvh] min-h-72"
        />

        <SegmentedControl v-model="mode" :options="MODES" label="وسيلة التنقل" />

        <AutoHeight>
          <FadeTransition>
            <AppButton
              v-if="!active"
              key="start"
              variant="gold"
              size="lg"
              icon="navigation"
              block
              @click="trip.start"
            >
              {{ data.contactEmail ? 'ابدأ الطريق من موضعي' : 'أظهر موضعي' }}
            </AppButton>

            <p
              v-else-if="arrived"
              key="arrived"
              role="status"
              class="flex items-center justify-center gap-2 rounded-2xl bg-success-soft p-4 text-lg font-extrabold text-green-900"
            >
              <AppIcon name="check-circle" :size="24" />
              وصلت إلى الصالون
            </p>

            <div
              v-else
              key="trip"
              class="flex min-h-18 items-center gap-3 rounded-2xl border border-line-strong py-2 ps-4 pe-2"
            >
              <p v-if="summary" class="min-w-0 flex-1">
                <span class="block text-xl font-extrabold tabular-nums">
                  {{ formatDistance(summary.distance) }}
                </span>
                <span class="block text-[15px] text-fg-muted">
                  نحو {{ formatTravelTime(summary.seconds) }}
                </span>
              </p>
              <p v-else-if="straight !== null && !trip.loading.value" class="min-w-0 flex-1">
                <span class="block text-xl font-extrabold tabular-nums">
                  {{ formatDistance(straight) }}
                </span>
                <span class="block text-[15px] text-fg-muted">مسافة مستقيمة</span>
              </p>
              <p
                v-else
                role="status"
                class="flex min-w-0 flex-1 items-center gap-2 text-[15px] font-semibold"
              >
                <AppSpinner :size="20" />
                {{ position ? 'يُرسم الطريق' : 'يُحدَّد موضعك' }}
              </p>
              <AppButton variant="secondary" icon="x" class="border-fg-subtle" @click="trip.stop">
                إيقاف
              </AppButton>
            </div>
          </FadeTransition>
        </AutoHeight>

        <PortalNotice :message="problem ? GEO_MESSAGES[problem] : ''" />
        <ExpandTransition>
          <p
            v-if="watching && coarse"
            role="status"
            class="flex items-start gap-2 rounded-xl bg-warning-soft p-3 text-[15px] font-semibold text-amber-950"
          >
            <AppIcon name="info" :size="18" class="mt-0.5 shrink-0" />
            موضعك تقريبي. فعّل GPS أو «الموقع الدقيق» ليُرسم الطريق.
          </p>
        </ExpandTransition>
        <ExpandTransition>
          <div
            v-if="watching && trip.errorMessage.value"
            role="alert"
            class="flex min-h-13 items-center gap-2 rounded-xl bg-warning-soft py-2 ps-3 pe-2 text-[15px] font-semibold text-amber-950"
          >
            <span class="flex-1">{{ trip.errorMessage.value }}</span>
            <AppButton
              v-if="trip.retryable.value"
              variant="secondary"
              class="shrink-0 border-fg-subtle"
              @click="trip.retry"
            >
              إعادة
            </AppButton>
          </div>
        </ExpandTransition>

        <AppButton
          :href="googleMapsUrl(shop, mode)"
          target="_blank"
          rel="noopener"
          variant="secondary"
          size="lg"
          icon="external"
          block
          class="border-fg-subtle"
        >
          فتح في خرائط Google
        </AppButton>

        <div class="text-center text-sm text-fg-muted">
          <p>موضعك لا يُحفظ.</p>
          <p v-if="data.contactEmail">
            للتواصل:
            <a :href="`mailto:${data.contactEmail}`" dir="ltr" class="font-semibold underline">{{
              data.contactEmail
            }}</a>
          </p>
          <!-- شرط خدمة الطريق (FOSSGIS) -->
          <p>
            <a
              href="https://www.openstreetmap.org/fixthemap"
              target="_blank"
              rel="noopener"
              class="font-semibold underline"
              >الإبلاغ عن خطأ في الخريطة</a
            >
          </p>
        </div>
      </div>
    </FadeTransition>
  </div>
</template>
