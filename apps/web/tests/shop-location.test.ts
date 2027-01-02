import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  distanceMeters,
  formatDistance,
  formatTravelTime,
  googleMapsUrl,
  hasArrived,
  isOffRoute,
  remainingSeconds,
  routeProgress,
} from '../app/utils/shop-location.ts'

// نقاط عامة في دمشق، لا موقع الصالون
const SHOP = { latitude: 33.5138, longitude: 36.2765 }
/** شرقاً 1 كم تقريباً ثم شمالاً 1 كم */
const CORNER: [number, number][] = [
  [33.5, 36.28],
  [33.5, 36.2908],
  [33.509, 36.2908],
]
const at = (latitude: number, longitude: number) => ({ latitude, longitude })
const near = (actual: number, expected: number, by: number) =>
  assert.ok(Math.abs(actual - expected) <= by, `${actual} ≠ ${expected}`)

describe('التقدّم على المسار', () => {
  it('في البداية: كل المسار باقٍ', () => {
    const { offset, remaining, ahead } = routeProgress(at(33.5, 36.28), CORNER)
    near(offset, 0, 0.5)
    near(remaining, 2002, 10)
    assert.equal(ahead.length, 3)
  })

  it('في المنتصف: يُسقَط على القطعة وينقص المتبقي وما قطعه يزول', () => {
    const { offset, remaining, ahead } = routeProgress(at(33.5002, 36.2854), CORNER)
    near(offset, 22, 1)
    near(remaining, 1501, 10)
    near(ahead[0]![0], 33.5, 1e-6)
    near(ahead[0]![1], 36.2854, 1e-6)
    assert.deepEqual(ahead.slice(1), CORNER.slice(1))
  })

  it('بعد النهاية: لا شيء باقٍ. ونقطتان متطابقتان لا تكسران الحساب', () => {
    near(routeProgress(at(33.51, 36.2908), CORNER).remaining, 0, 0.5)
    const twin: [number, number][] = [CORNER[0]!, CORNER[0]!, CORNER[1]!]
    near(routeProgress(at(33.5, 36.28), twin).remaining, 1001, 5)
  })
})

it('الخروج عن المسار: 50م، أو أوسع مع دقة ضعيفة', () => {
  assert.equal(isOffRoute(49, 5), false)
  assert.equal(isOffRoute(51, 5), true)
  assert.equal(isOffRoute(100, 80), false)
  assert.equal(isOffRoute(130, 80), true)
})

it('الوصول قرب الصالون وبدقة كافية', () => {
  const close = at(33.5139, 36.2765)
  assert.equal(hasArrived({ ...close, accuracy: 15 }, SHOP), true)
  assert.equal(hasArrived({ ...close, accuracy: 800 }, SHOP), false)
  assert.equal(hasArrived({ ...at(33.515, 36.2765), accuracy: 5 }, SHOP), false)
})

it('الوقت المتبقي بنسبة المسافة، ولا يزيد على الكامل', () => {
  const route = { distance: 1000, duration: 600, points: CORNER }
  assert.equal(remainingSeconds(route, 500), 300)
  assert.equal(remainingSeconds(route, 2000), 600)
  assert.equal(remainingSeconds({ ...route, distance: 0 }, 10), 0)
})

it('المسافة والمدة بنص مقروء', () => {
  assert.deepEqual([0, 347, 994, 996, 1240, 9960, 23_600].map(formatDistance), [
    '0 م',
    '350 م',
    '990 م',
    '1 كم',
    '1.2 كم',
    '10 كم',
    '24 كم',
  ])
  assert.deepEqual([0, 120, 300, 660, 4200].map(formatTravelTime), [
    'دقيقة',
    'دقيقتان',
    '5 دقائق',
    '11 دقيقة',
    'ساعة و10 د',
  ])
})

it('المسافة المستقيمة كما في الخادم، ورابط Google بالوسيلة', () => {
  near(distanceMeters(at(33.5, 36.292), SHOP), 2103, 15)
  assert.equal(
    googleMapsUrl(SHOP, 'foot'),
    'https://www.google.com/maps/dir/?api=1&destination=33.5138%2C36.2765&travelmode=walking',
  )
  assert.match(googleMapsUrl(SHOP, 'car'), /driving/)
})
