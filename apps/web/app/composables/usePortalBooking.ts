import type { PortalAvailability, PortalBooking, PortalBookings, PortalService } from '~/types/api'
import type { ApiError } from '~/utils/handle-error'

/**
 * مواعيد الزبون وحجزه لنفسه (docs/CUSTOMER_BOOKING_PLAN.md — المرحلة 4). الخادم يقرّر المتاح والحدود
 * والإلغاء؛ وهنا الخطوات وما يلي كل رد.
 * @param onOutdated حالة التسجيل تغيّرت (أُوقف الوصول أو انتهت الجلسة): الصفحة تجلبها من جديد
 */
export function usePortalBooking(onOutdated: () => void) {
  const { $api } = useNuxtApp()
  const toast = useToast()
  const { confirm } = useConfirm()

  const step = ref<BookingStep>('home')
  const forward = ref(true)
  const serviceId = ref<string | null>(null)
  const date = ref<string | null>(null)
  const startAt = ref<string | null>(null)
  const notes = ref('')
  /** سبب إعادة الزبون إلى خطوة سابقة، أو فشل التأكيد */
  const notice = ref('')
  const submitting = ref(false)
  const cancellingId = ref<string | null>(null)
  const booked = shallowRef<PortalBooking | null>(null)
  let attempt: BookingAttempt | null = null

  const ended = (error: ApiError) => {
    if (failureTarget(error) === 'session') onOutdated()
  }

  const list = useApiState((signal) => $api<PortalBookings>('/portal/bookings', { signal }), {
    immediate: true,
    onError: ended,
    // القائمة تحسم محاولة انقطع الاتصال قبل ردّها: تمّت أو لم تتم
    onSuccess(data) {
      if (!attempt?.uncertain) return
      attempt.uncertain = false
      const found = findAttempt(data, attempt)
      if (!found) return
      attempt = null
      if (step.value !== 'home') succeed(found)
    },
  })
  const services = useApiState((signal) => $api<PortalService[]>('/portal/services', { signal }), {
    onError: ended,
    onSuccess(data) {
      if (data.some((s) => s.id === serviceId.value)) return
      serviceId.value = initialService(data, list.data.value?.lastServiceId ?? null)
    },
  })
  const availability = useApiState(
    async (signal, id: string) => ({
      serviceId: id,
      ...(await $api<PortalAvailability>('/portal/availability', {
        query: { serviceId: id },
        signal,
      })),
    }),
    {
      onError(error) {
        const target = failureTarget(error)
        if (target !== 'retry') leaveTo(target, error.message)
      },
    },
  )

  const timezone = computed(() => list.data.value?.timezone ?? DEFAULT_TZ)
  const service = computed(() => services.data.value?.find((s) => s.id === serviceId.value) ?? null)
  /** أوقات الخدمة المختارة وحدها: بعد تغييرها لا تُعرض أوقات السابقة */
  const times = computed(() =>
    availability.data.value?.serviceId === serviceId.value ? availability.data.value : null,
  )
  const day = computed(() => activeDay(times.value?.days ?? [], date.value))

  function goTo(next: BookingStep): void {
    const from = step.value
    if (next === from) return
    forward.value = STEP_ORDER.indexOf(next) > STEP_ORDER.indexOf(from)
    step.value = next
    // شاشة النجاح حدّثتها للتو
    if (next === 'home' && from !== 'done') void list.refresh()
  }

  function back(depth = STEP_DEPTH[step.value] - 1): void {
    notice.value = ''
    goTo(stepAtDepth(depth))
  }
  useStepBack(
    () => STEP_DEPTH[step.value],
    back,
    () => !submitting.value,
  )

  function loadTimes(): void {
    if (serviceId.value) void availability.execute(serviceId.value)
  }

  function start(): void {
    startAt.value = null
    date.value = null
    notes.value = ''
    notice.value = ''
    goTo('service')
    void services.execute()
  }

  function toTimes(): void {
    if (!serviceId.value) return
    notice.value = ''
    goTo('time')
    loadTimes()
  }

  function pick(time: string): void {
    startAt.value = time
    date.value = times.value?.days.find((d) => d.times.includes(time))?.date ?? null
    notice.value = ''
    goTo('confirm')
  }

  function succeed(booking: PortalBooking): void {
    attempt = null
    startAt.value = null
    notes.value = ''
    notice.value = ''
    booked.value = booking
    goTo('done')
    void list.refresh()
  }

  /** ما يلي رفض الخادم */
  function leaveTo(target: ReturnType<typeof failureTarget>, message: string): void {
    if (target === 'session') return onOutdated()
    if (target === 'home') {
      toast.error(message)
      return goTo('home')
    }
    notice.value = message
    if (target === 'time') {
      startAt.value = null
      goTo('time')
      loadTimes()
    } else if (target === 'service') {
      serviceId.value = null
      goTo('service')
      void services.refresh()
    }
  }

  async function submit(): Promise<void> {
    if (submitting.value || !serviceId.value || !startAt.value) return
    submitting.value = true
    notice.value = ''
    try {
      const next = nextAttempt(
        attempt,
        { serviceId: serviceId.value, startAt: startAt.value },
        newRequestId,
      )
      // اختيار جديد ومحاولة سابقة مجهولة المصير: تُحسم أولاً وإلا صار له موعدان
      if (attempt?.uncertain && attempt.requestId !== next.requestId) {
        await list.refresh()
        if (!attempt) return
        if (attempt.uncertain) {
          notice.value = list.errorMessage.value
          return
        }
      }
      attempt = next
      succeed(
        await $api<PortalBooking>('/portal/bookings', {
          method: 'POST',
          body: {
            requestId: next.requestId,
            serviceId: next.serviceId,
            startAt: next.startAt,
            ...(notes.value.trim() ? { notes: notes.value.trim() } : {}),
          },
        }),
      )
    } catch (error) {
      const failure = toApiError(error)
      if (attempt) attempt.uncertain = isUncertain(failure)
      leaveTo(failureTarget(failure), failure.message)
    } finally {
      submitting.value = false
    }
  }

  async function cancel(booking: PortalBooking): Promise<void> {
    if (cancellingId.value) return
    const agreed = await confirm({
      title: 'إلغاء هذا الموعد؟',
      message: `${booking.serviceName}، ${dayTimeLabel(booking.startAt, timezone.value)}`,
      confirmLabel: 'نعم، ألغِه',
      cancelLabel: 'إبقاء الموعد',
      tone: 'danger',
    })
    if (!agreed) return
    cancellingId.value = booking.id
    try {
      await $api(`/portal/bookings/${booking.id}/cancel`, { method: 'POST' })
      toast.success('أُلغي الموعد')
    } catch (error) {
      const failure = toApiError(error)
      ended(failure)
      toast.error(failure.message)
    }
    await list.refresh()
    cancellingId.value = null
  }

  // العودة إلى الصفحة بعد غياب: قد يكون الطاقم غيّر المواعيد أو حُجزت الأوقات
  const onVisible = () => {
    if (document.visibilityState !== 'visible' || submitting.value) return
    void list.refresh()
    if (step.value === 'time') loadTimes()
  }
  // الصالون غيّر موعداً والصفحة مفتوحة
  usePushMessages('my-booking-', () => void list.refresh())
  onMounted(() => document.addEventListener('visibilitychange', onVisible))
  onBeforeUnmount(() => document.removeEventListener('visibilitychange', onVisible))

  return {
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
  }
}
