<script setup lang="ts">
/** شاشة الزبون المقبول: «مواعيدي» ثم الخدمة ← الوقت ← التأكيد ← تم الحجز، وزر الرجوع يعيد خطوة */
defineProps<{ name: string; located: boolean }>()
const emit = defineEmits<{ leave: []; outdated: [] }>()

const {
  step,
  forward,
  list,
  services,
  availability,
  timezone,
  serviceId,
  service,
  times,
  day,
  date,
  startAt,
  notes,
  notice,
  submitting,
  cancellingId,
  booked,
  start,
  toTimes,
  loadTimes,
  pick,
  submit,
  cancel,
  back,
  goTo,
} = usePortalBooking(() => emit('outdated'))

const listData = list.data
const servicesData = services.data

/** null = فات وقت الإلغاء قبل الحجز (موعد خلال أقل من المهلة) */
const deadline = computed(() =>
  startAt.value && times.value
    ? cancelDeadline(startAt.value, times.value.cancelLeadMinutes)
    : null,
)
</script>

<template>
  <div>
    <AutoHeight>
      <Transition
        :name="forward ? 'day-next' : 'day-prev'"
        mode="out-in"
        @after-enter="focusHeading"
      >
        <PortalAppointments
          v-if="step === 'home'"
          key="home"
          :name="name"
          :list="listData"
          :error="list.errorMessage.value"
          :loading="list.loading.value"
          :cancelling-id="cancellingId"
          @book="start"
          @cancel="cancel"
          @retry="list.refresh"
        />

        <div v-else-if="step === 'service'" key="service" class="flex flex-col gap-4">
          <PortalStepHeader title="اختر الخدمة" :number="1" @back="back()" />
          <PortalNotice :message="notice" />
          <PortalServiceStep
            v-model="serviceId"
            :services="servicesData"
            :error="services.errorMessage.value"
            :loading="services.loading.value"
            @next="toTimes"
            @retry="services.refresh"
          />
        </div>

        <div v-else-if="step === 'time'" key="time" class="flex flex-col gap-4">
          <PortalStepHeader title="اختر الوقت" :number="2" @back="back()" />
          <PortalNotice :message="notice" />
          <PortalTimeStep
            :times="times"
            :day="day"
            :selected="startAt"
            :timezone="timezone"
            :error="availability.errorMessage.value"
            :loading="availability.loading.value"
            @day="date = $event"
            @pick="pick"
            @retry="loadTimes"
          />
        </div>

        <form
          v-else-if="step === 'confirm'"
          key="confirm"
          class="flex flex-col gap-4"
          @submit.prevent="submit"
        >
          <PortalStepHeader title="تأكيد الحجز" :number="3" :disabled="submitting" @back="back()" />
          <PortalBookingSummary
            v-if="service && startAt"
            :service-name="service.name"
            :start-at="startAt"
            :duration-minutes="service.durationMinutes"
            :timezone="timezone"
          />
          <p v-if="deadline" class="text-[15px] text-fg-muted">
            يمكنك إلغاؤه حتى {{ dayTimeLabel(deadline, timezone) }}.
          </p>
          <p
            v-else
            class="flex items-start gap-2 rounded-xl bg-warning-soft p-3 text-[15px] font-semibold text-amber-950"
          >
            <AppIcon name="info" :size="18" class="mt-0.5 shrink-0" />
            الموعد قريب، فلن تستطيع إلغاءه من هنا بعد الحجز.
          </p>
          <div class="flex flex-col gap-1.5">
            <label for="portal-notes" class="text-sm font-semibold">ملاحظة للصالون (اختياري)</label>
            <AppTextarea
              id="portal-notes"
              v-model="notes"
              rows="2"
              maxlength="300"
              class="border-fg-subtle"
              :disabled="submitting"
            />
          </div>
          <PortalNotice :message="notice" />
          <AppButton type="submit" size="lg" block :loading="submitting">
            {{ notice ? 'إعادة المحاولة' : 'تأكيد الحجز' }}
          </AppButton>
        </form>

        <div v-else key="done" class="flex flex-col gap-5">
          <PortalStatus icon="check-circle" tone="success" title="تم الحجز" />
          <PortalBookingSummary
            v-if="booked"
            :service-name="booked.serviceName"
            :start-at="booked.startAt"
            :duration-minutes="booked.durationMinutes"
            :timezone="timezone"
          />
          <AppButton size="lg" block @click="goTo('home')">مواعيدي</AppButton>
        </div>
      </Transition>
    </AutoHeight>
    <Collapse :open="step === 'home'" inner-class="-mx-1 px-1 pb-1">
      <div class="flex flex-col gap-4 pt-4">
        <PortalLocationLink :located="located" />
        <PortalPush about="bookings" />
        <AppButton variant="ghost" icon="logout" class="self-center" @click="emit('leave')">
          الخروج من هذا الجهاز
        </AppButton>
      </div>
    </Collapse>
  </div>
</template>
