import type { GeoReading } from '~/utils/shop-location'

export type GeoProblem = 'unsupported' | 'denied' | 'unavailable'

/** بلا رمز الخطأ: المهلة والتعذّر يعالَجان بالطريقة نفسها (الخروج إلى مكان مكشوف) */
export const GEO_MESSAGES: Record<GeoProblem, string> = {
  unsupported: 'هذا المتصفح لا يتيح تحديد الموقع.',
  denied: 'الموقع محجوب عن هذه الصفحة. فعّل GPS واسمح بالموقع في إعدادات المتصفح، ثم أعد المحاولة.',
  unavailable: 'تعذّر تحديد موضعك. فعّل GPS، أو اقترب من نافذة أو مكان مكشوف.',
}

const toReading = ({ coords }: GeolocationPosition): GeoReading => ({
  latitude: coords.latitude,
  longitude: coords.longitude,
  accuracy: coords.accuracy,
})

/** موضع الجهاز: قراءة واحدة دقيقة، أو متابعة حتى stop. يتوقف وحده بمغادرة الصفحة */
export function useGeolocation() {
  const position = shallowRef<GeoReading | null>(null)
  const problem = ref<GeoProblem | null>(null)
  const watching = ref(false)
  let watchId: number | null = null

  function stop(): void {
    if (watchId !== null) navigator.geolocation.clearWatch(watchId)
    watchId = null
    watching.value = false
  }

  function start(onReading?: (reading: GeoReading) => void): void {
    stop()
    problem.value = null
    // خارج HTTPS يرفض المتصفح بلا سؤال، فيبدو كأن المستخدم هو من رفض
    if (!window.isSecureContext || !('geolocation' in navigator)) {
      problem.value = 'unsupported'
      return
    }
    watching.value = true
    watchId = navigator.geolocation.watchPosition(
      (found) => {
        problem.value = null
        position.value = toReading(found)
        onReading?.(position.value)
      },
      (error) => {
        const denied = error.code === error.PERMISSION_DENIED
        problem.value = denied ? 'denied' : 'unavailable'
        // غير الرفض عابر: المتصفح يواصل المحاولة
        if (denied) stop()
      },
      { enableHighAccuracy: true, maximumAge: 2_000, timeout: 20_000 },
    )
  }

  /** أدق قراءة خلال المهلة: أول قراءة كثيراً ما تكون من الشبكة وخطؤها مئات الأمتار */
  function locate(timeoutMs = 15_000): Promise<GeoReading | null> {
    return new Promise((resolve) => {
      let best: GeoReading | null = null
      const finish = () => {
        clearTimeout(timer)
        unwatch()
        stop()
        if (best) problem.value = null
        else problem.value ??= 'unavailable'
        resolve(best)
      }
      const timer = setTimeout(finish, timeoutMs)
      start((reading) => {
        if (!best || reading.accuracy < best.accuracy) best = reading
        if (best.accuracy <= GOOD_ACCURACY_M) finish()
      })
      // رفض أو عدم دعم أو مغادرة الصفحة: لا انتظار للمهلة
      const unwatch = watch(watching, (on) => !on && finish(), { flush: 'sync' })
      if (!watching.value) finish()
    })
  }

  onBeforeUnmount(stop)
  return { position, problem, watching, start, stop, locate }
}
