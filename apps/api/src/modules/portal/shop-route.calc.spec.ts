import { distanceMeters, roundCoordinates, shopLocation } from '../../common/utils/geo'
import { parseRoute, RequestWindow, routeUrl } from './shop-route.calc'

const A = { latitude: 33.5, longitude: 36.292 }
const B = { latitude: 33.5138, longitude: 36.2765 }

describe('geo', () => {
  it('المسافة المستقيمة', () => {
    expect(distanceMeters(A, A)).toBe(0)
    expect(distanceMeters(A, B)).toBeGreaterThan(2050)
    expect(distanceMeters(A, B)).toBeLessThan(2150)
    expect(
      distanceMeters({ latitude: 0, longitude: 0 }, { latitude: 0, longitude: 180 }),
    ).toBeCloseTo(Math.PI * 6_371_000, -2)
  })

  it('التقريب، والموقع الناقص ليس موقعاً، والصفر إحداثي صالح', () => {
    expect(roundCoordinates({ latitude: 33.12345678, longitude: -0.00000049 })).toEqual({
      latitude: 33.123457,
      longitude: -0,
    })
    expect(shopLocation({ latitude: null, longitude: null })).toBeNull()
    expect(shopLocation({ latitude: 33, longitude: null })).toBeNull()
    expect(shopLocation({ latitude: 0, longitude: 0 })).toEqual({ latitude: 0, longitude: 0 })
  })
})

describe('routeUrl', () => {
  it('الطول قبل العرض، وشرطة أخيرة في الرابط لا تضرّ', () => {
    expect(routeUrl('https://r.test/', A, B, 'car')).toBe(
      'https://r.test/routed-car/route/v1/driving/36.292,33.5;36.2765,33.5138?overview=full&geometries=geojson',
    )
  })
})

describe('parseRoute', () => {
  const ok = (route: object) => ({ code: 'Ok', routes: [route] })
  const coordinates = [
    [36.292, 33.5],
    [36.2765, 33.5138],
  ]
  const route = { distance: 10.4, duration: 5.6, geometry: { coordinates } }

  it('يقلب الترتيب إلى العرض ثم الطول', () => {
    expect(parseRoute(ok(route))).toEqual({
      distance: 10,
      duration: 6,
      points: [
        [33.5, 36.292],
        [33.5138, 36.2765],
      ],
    })
  })

  it.each(['NoRoute', 'NoSegment'])('%s = لا طريق', (code) => {
    expect(parseRoute({ code })).toBe('no-route')
  })

  it.each([
    null,
    'نص',
    {},
    { code: 'Ok' },
    { code: 'Ok', routes: [] },
    ok({ ...route, distance: '10' }),
    ok({ ...route, duration: -1 }),
    ok({ ...route, geometry: null }),
    ok({ ...route, geometry: { coordinates: [coordinates[0]] } }),
    ok({ ...route, geometry: { coordinates: [coordinates[0], [36, 'x']] } }),
    ok({ ...route, geometry: { coordinates: [coordinates[0], [36, 120]] } }),
  ])('رد لا يُفهم %#', (body) => {
    expect(parseRoute(body)).toBeNull()
  })
})

describe('RequestWindow', () => {
  it('النافذة تتحرك، والمرفوض لا يُحسب', () => {
    const window = new RequestWindow({ requests: 2, windowMs: 100 })
    expect([0, 50, 60, 99].map((t) => window.take(t))).toEqual([true, true, false, false])
    expect([100, 101, 150].map((t) => window.take(t))).toEqual([true, false, true])
  })
})
