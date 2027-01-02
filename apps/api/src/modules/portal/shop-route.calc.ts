/** منطق مسار الصالون (docs/SHOP_LOCATION_PLAN.md) بلا شبكة ولا قاعدة */
import { type Coordinates, roundCoordinates } from '../../common/utils/geo'

export const ROUTE_MODES = ['foot', 'car'] as const
export type RouteMode = (typeof ROUTE_MODES)[number]

/** أبعد من هذا ليس زبوناً في طريقه، ومساره ثقيل على خدمة مجانية */
export const MAX_ROUTE_DISTANCE_M = 200_000
/** شرط FOSSGIS: متوسط 10 طلبات في الدقيقة للموقع كله، لا لكل زائر */
export const UPSTREAM_LIMIT = { requests: 10, windowMs: 60_000 }

export interface ShopRoute {
  /** بالأمتار */
  distance: number
  /** بالثواني */
  duration: number
  /** [خط العرض، خط الطول] من البداية إلى الصالون */
  points: [number, number][]
}

/** OSRM يكتب الطول قبل العرض */
export function routeUrl(
  baseUrl: string,
  from: Coordinates,
  to: Coordinates,
  mode: RouteMode,
): string {
  const point = (c: Coordinates) => `${c.longitude},${c.latitude}`
  const path = `routed-${mode}/route/v1/driving/${point(roundCoordinates(from))};${point(to)}`
  return `${baseUrl.replace(/\/+$/, '')}/${path}?overview=full&geometries=geojson`
}

const isCoordinate = (value: unknown, max: number): value is number =>
  typeof value === 'number' && Math.abs(value) <= max
const isAmount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0

/** رد OSRM، أو 'no-route' حين لا طريق يصل، أو null لرد لا يُفهم (خدمة خارجية: لا يُمرَّر كما هو) */
export function parseRoute(body: unknown): ShopRoute | 'no-route' | null {
  const { code, routes } = (body ?? {}) as { code?: unknown; routes?: unknown }
  if (code === 'NoRoute' || code === 'NoSegment') return 'no-route'
  if (code !== 'Ok' || !Array.isArray(routes)) return null
  const route = routes[0] as
    { distance?: unknown; duration?: unknown; geometry?: { coordinates?: unknown } } | undefined
  const coordinates = route?.geometry?.coordinates
  if (!route || !isAmount(route.distance) || !isAmount(route.duration)) return null
  if (!Array.isArray(coordinates) || coordinates.length < 2) return null
  const points: [number, number][] = []
  for (const pair of coordinates as unknown[]) {
    const [longitude, latitude] = Array.isArray(pair) ? (pair as unknown[]) : []
    if (!isCoordinate(latitude, 90) || !isCoordinate(longitude, 180)) return null
    points.push([latitude, longitude])
  }
  return { distance: Math.round(route.distance), duration: Math.round(route.duration), points }
}

/** سقف طلبات في نافذة متحركة */
export class RequestWindow {
  private times: number[] = []

  constructor(private readonly limit: { requests: number; windowMs: number }) {}

  /** false = بلغ السقف، ولا يُحسب هذا الطلب */
  take(now: number): boolean {
    this.times = this.times.filter((time) => now - time < this.limit.windowMs)
    if (this.times.length >= this.limit.requests) return false
    this.times.push(now)
    return true
  }
}
