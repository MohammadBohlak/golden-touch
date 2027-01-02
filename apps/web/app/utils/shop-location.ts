/** منطق موقع الصالون والطريق إليه (docs/SHOP_LOCATION_PLAN.md) — ملف نقي يُختبر عبر node --test */
import type { Coordinates, RouteMode, ShopRoute } from '~/types/api'
import { formatDuration, formatNumber } from './format.ts'

/** قراءة GPS: الموضع ونصف قطر دقته بالأمتار */
export interface GeoReading extends Coordinates {
  accuracy: number
}

/** قراءة المدير: أدق من هذا تكفي فلا ينتظر، وأسوأ من هذا يُنبَّه إلى تصحيح الدبوس */
export const GOOD_ACCURACY_M = 10
export const POOR_ACCURACY_M = 50
/** تغيير الموقع المحفوظ بأكثر من هذا يُنبَّه إليه قبل الحفظ */
export const MOVED_FAR_M = 100
/** أسوأ من هذا موضع تقريبي (شبكة لا GPS، أو «الموقع الدقيق» معطّل): المسار منه مضلِّل */
export const COARSE_ACCURACY_M = 500
export const ARRIVED_M = 30
const OFF_ROUTE_M = 50
/** السقف 10 طلبات في الدقيقة للموقع كله، فلا يُعاد الحساب مع كل خطوة */
export const REROUTE_AFTER_MS = 30_000
export const RETRY_AFTER_MS = 60_000

const EARTH_RADIUS_M = 6_371_000
const radians = (degrees: number) => (degrees * Math.PI) / 180

/** المسافة المستقيمة بالأمتار. نسخة الواجهة من apps/api/src/common/utils/geo.ts */
export function distanceMeters(a: Coordinates, b: Coordinates): number {
  const dLat = radians(b.latitude - a.latitude)
  const dLng = radians(b.longitude - a.longitude)
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(radians(a.latitude)) * Math.cos(radians(b.latitude)) * Math.sin(dLng / 2) ** 2
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)))
}

export interface RouteProgress {
  /** بُعد الزبون عن المسار بالأمتار */
  offset: number
  /** المتبقي على المسار بالأمتار */
  remaining: number
  /** ما بقي من المسار، من أقرب نقطة عليه إلى الصالون */
  ahead: [number, number][]
}

/** موضع الزبون على المسار: يُسقَط على أقرب قطعة منه، في مستوى محلي (المسافات قصيرة) */
export function routeProgress(position: Coordinates, points: ShopRoute['points']): RouteProgress {
  const scaleY = radians(1) * EARTH_RADIUS_M
  const scaleX = scaleY * Math.cos(radians(position.latitude))
  const local = points.map(([lat, lng]) => ({
    x: (lng - position.longitude) * scaleX,
    y: (lat - position.latitude) * scaleY,
  }))
  let best = { offset: Infinity, index: 0, x: 0, y: 0 }
  for (let i = 0; i < local.length - 1; i++) {
    const [a, b] = [local[i]!, local[i + 1]!]
    const [dx, dy] = [b.x - a.x, b.y - a.y]
    const length = dx * dx + dy * dy
    const t = length ? Math.min(1, Math.max(0, -(a.x * dx + a.y * dy) / length)) : 0
    const [x, y] = [a.x + t * dx, a.y + t * dy]
    const offset = Math.hypot(x, y)
    if (offset < best.offset) best = { offset, index: i, x, y }
  }
  const rest = local.slice(best.index + 1)
  let remaining = 0
  let from: { x: number; y: number } = best
  for (const point of rest) {
    remaining += Math.hypot(point.x - from.x, point.y - from.y)
    from = point
  }
  return {
    offset: best.offset,
    remaining,
    ahead: [
      [position.latitude + best.y / scaleY, position.longitude + best.x / scaleX],
      ...points.slice(best.index + 1),
    ],
  }
}

/** خرج عن المسار فعلاً، لا لضعف دقة GPS */
export function isOffRoute(offset: number, accuracy: number): boolean {
  return offset > Math.max(OFF_ROUTE_M, accuracy * 1.5)
}

/** الدقة شرط: موضع تقريبي قرب الصالون ليس وصولاً */
export function hasArrived(reading: GeoReading, shop: Coordinates): boolean {
  return reading.accuracy <= 100 && distanceMeters(reading, shop) <= ARRIVED_M
}

/** الوقت المتبقي بنسبة ما بقي من المسافة */
export function remainingSeconds(route: ShopRoute, remaining: number): number {
  return route.distance ? route.duration * Math.min(1, remaining / route.distance) : 0
}

/** "350 م" · "1.2 كم" · "24 كم" */
export function formatDistance(meters: number): string {
  const tens = Math.round(meters / 10) * 10
  if (tens < 1000) return `${formatNumber(tens)} م`
  const km = meters / 1000
  return `${formatNumber(km < 10 ? Math.round(km * 10) / 10 : Math.round(km))} كم`
}

/** مدة الطريق بتمييز عربي صحيح: دقيقة، دقيقتان، 5 دقائق، 15 دقيقة، ساعة و10 د */
export function formatTravelTime(seconds: number): string {
  const minutes = Math.max(1, Math.round(seconds / 60))
  if (minutes >= 60) return formatDuration(minutes)
  if (minutes === 1) return 'دقيقة'
  if (minutes === 2) return 'دقيقتان'
  return minutes <= 10 ? `${minutes} دقائق` : `${minutes} دقيقة`
}

/** يفتح التطبيق إن كان مثبّتاً، وإلا الموقع. البداية موضع الهاتف نفسه */
export function googleMapsUrl(shop: Coordinates, mode: RouteMode): string {
  const query = new URLSearchParams({
    api: '1',
    destination: `${shop.latitude},${shop.longitude}`,
    travelmode: mode === 'foot' ? 'walking' : 'driving',
  })
  return `https://www.google.com/maps/dir/?${query.toString()}`
}
