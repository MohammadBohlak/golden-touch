import type { Coordinates, RouteMode, ShopRoute } from '~/types/api'
import type { GeoReading } from '~/utils/shop-location'

/**
 * الطريق إلى الصالون: متابعة موضع الزبون، والمسار لكل وسيلة تنقل، وإعادة حسابه إن خرج عنه.
 * الموضع يبقى في الصفحة، ولا يُرسل إلا لطلب المسار.
 */
export function useShopRoute(shop: () => Coordinates | null, routable: () => boolean) {
  const { $api } = useNuxtApp()
  const geo = useGeolocation()
  const { position, problem, watching } = geo
  /** قرار صاحب المشروع: يبدأ مشياً */
  const mode = ref<RouteMode>('foot')
  const arrived = ref(false)
  const routes = shallowReactive<Partial<Record<RouteMode, ShopRoute>>>({})
  /** لا طلب تلقائي قبله: يمنع استهلاك السقف العام بالتكرار */
  let nextAt = 0

  const request = useApiState((signal, from: Coordinates, by: RouteMode) =>
    $api<ShopRoute>('/portal/route', {
      method: 'POST',
      body: { latitude: from.latitude, longitude: from.longitude, mode: by },
      signal,
    }),
  )

  const route = computed(() => routes[mode.value] ?? null)
  /** 422: لا طريق أو بعيد جداً، والتكرار لا يغيّره */
  const final = computed(() => request.error.value?.status === 422)
  const coarse = computed(() => (position.value?.accuracy ?? 0) > COARSE_ACCURACY_M)
  const progress = computed(() =>
    position.value && route.value ? routeProgress(position.value, route.value.points) : null,
  )
  /** المسافة المستقيمة: ما يبقى حين لا مسار */
  const straight = computed(() => {
    const target = shop()
    return position.value && target ? distanceMeters(position.value, target) : null
  })
  const summary = computed(() => {
    if (!route.value || !progress.value) return null
    return {
      distance: progress.value.remaining,
      seconds: remainingSeconds(route.value, progress.value.remaining),
    }
  })

  async function load(): Promise<void> {
    if (!position.value || coarse.value || !routable()) return
    const by = mode.value
    nextAt = Infinity
    const found = await request.execute(position.value, by)
    if (by !== mode.value) return // بدّل الوسيلة أثناء الطلب، ولها طلبها
    if (found) routes[by] = found
    nextAt = final.value ? Infinity : Date.now() + (found ? REROUTE_AFTER_MS : RETRY_AFTER_MS)
  }

  function onReading(reading: GeoReading): void {
    const target = shop()
    if (target && hasArrived(reading, target)) {
      arrived.value = true
      request.abort()
      geo.stop()
      return
    }
    const off = progress.value && isOffRoute(progress.value.offset, reading.accuracy)
    if ((!route.value || off) && Date.now() >= nextAt) void load()
  }

  function start(): void {
    arrived.value = false
    nextAt = 0
    geo.start(onReading)
  }

  function stop(): void {
    geo.stop()
    request.abort()
    request.error.value = null
    position.value = null
    delete routes.foot
    delete routes.car
  }

  watch(mode, () => {
    request.abort()
    request.error.value = null
    nextAt = 0
    if (watching.value && position.value) onReading(position.value)
  })

  useWakeLock(() => watching.value)

  return {
    mode,
    position,
    problem,
    watching,
    arrived,
    coarse,
    route,
    progress,
    straight,
    summary,
    loading: request.loading,
    errorMessage: request.errorMessage,
    retryable: computed(() => !final.value),
    start,
    stop,
    retry: load,
  }
}
