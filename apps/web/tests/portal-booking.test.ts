import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { PortalBookings } from '../app/types/api.ts'
import {
  activeDay,
  cancelDeadline,
  dayState,
  failureTarget,
  findAttempt,
  groupTimes,
  initialService,
  isUncertain,
  newRequestId,
  nextAttempt,
  STEP_DEPTH,
  STEP_ORDER,
  stepAtDepth,
} from '../app/utils/portal-booking.ts'
import { dayTimeLabel } from '../app/utils/datetime.ts'

const TZ = 'Asia/Damascus' // UTC+3
const day = (date: string, times: string[] = [], closed = false) => ({ date, closed, times })
const service = (id: string) => ({ id, name: id, durationMinutes: 30 })

describe('الخطوات والرجوع', () => {
  it('كل رجوع يعيد خطوة، والنجاح يعود إلى «مواعيدي» لا إلى التأكيد', () => {
    for (const step of STEP_ORDER.slice(0, 4)) assert.equal(stepAtDepth(STEP_DEPTH[step]), step)
    assert.equal(stepAtDepth(STEP_DEPTH.confirm - 1), 'time')
    assert.equal(stepAtDepth(STEP_DEPTH.done - 1), 'home')
    assert.equal(stepAtDepth(-1), 'home')
  })
})

describe('الخدمة المحدّدة مسبقاً', () => {
  it('آخر ما حجزه إن بقي متاحاً، أو الوحيدة', () => {
    assert.equal(initialService([service('a'), service('b')], 'b'), 'b')
    assert.equal(initialService([service('a'), service('b')], 'gone'), null)
    assert.equal(initialService([service('a'), service('b')], null), null)
    assert.equal(initialService([service('a')], 'gone'), 'a')
    assert.equal(initialService([], 'a'), null)
  })
})

describe('الأيام', () => {
  const full = day('2026-12-24')
  const closed = day('2026-12-25', [], true)
  const sat = day('2026-12-26', ['2026-12-26T08:00:00.000Z'])
  const sun = day('2026-12-27', ['2026-12-27T08:00:00.000Z'])

  it('العطلة غير الممتلئ', () => {
    assert.deepEqual([full, closed, sat].map(dayState), ['full', 'closed', 'open'])
  })

  it('المختار ما دام فيه وقت، وإلا أول متاح', () => {
    const days = [full, closed, sat, sun]
    assert.equal(activeDay(days, '2026-12-27'), sun)
    assert.equal(activeDay(days, '2026-12-24'), sat)
    assert.equal(activeDay(days, null), sat)
    assert.equal(activeDay([full, closed], null), null)
    assert.equal(activeDay([], null), null)
  })
})

describe('الأوقات بتوقيت الصالون', () => {
  it('حسب الفترة، بحدودها', () => {
    const times = ['08:30', '09:00', '13:30', '14:00'].map((t) => `2026-12-26T${t}:00.000Z`)
    assert.deepEqual(
      groupTimes(day('2026-12-26', times), TZ).map((g) => [g.label, g.times.length]),
      [
        ['الصباح', 1],
        ['بعد الظهر', 2],
        ['المساء', 1],
      ],
    )
  })

  it('بعد منتصف الليل: مجموعة مستقلة باسم اليوم الفعلي', () => {
    const times = ['2026-12-26T20:30:00.000Z', '2026-12-26T21:30:00.000Z']
    const groups = groupTimes(day('2026-12-26', times), TZ)
    assert.equal(groups.length, 2)
    assert.equal(groups[0]!.label, 'المساء')
    assert.match(groups[1]!.label, /بعد منتصف الليل، الأحد/)
  })

  it('تسمية نسبية قريبة، وتاريخ كامل بعدها', () => {
    const now = new Date('2026-12-24T09:00:00.000Z')
    assert.equal(dayTimeLabel('2026-12-24T13:30:00.000Z', TZ, now), 'اليوم، 4:30\u00A0م')
    assert.equal(dayTimeLabel('2026-12-25T07:00:00.000Z', TZ, now), 'غداً، 10:00\u00A0ص')
    assert.match(dayTimeLabel('2026-12-31T07:00:00.000Z', TZ, now), /الخميس.*31.*، 10:00\u00A0ص/)
  })

  it('مهلة الإلغاء: لحظتها، أو null إن فاتت', () => {
    const start = '2026-12-24T12:00:00.000Z'
    const at = (iso: string) => cancelDeadline(start, 120, new Date(iso))?.toISOString() ?? null
    assert.equal(at('2026-12-24T09:59:00.000Z'), '2026-12-24T10:00:00.000Z')
    assert.equal(at('2026-12-24T10:00:00.000Z'), null)
    assert.equal(at('2026-12-24T10:30:00.000Z'), null)
  })
})

describe('معرّف المحاولة', () => {
  const choice = { serviceId: 's', startAt: '2026-12-26T08:00:00.000Z' }
  let n = 0
  const id = () => `id-${++n}`

  it('نفسه عند إعادة الإرسال، وجديد عند تغيّر الخدمة أو الوقت', () => {
    const first = nextAttempt(null, choice, id)
    assert.equal(nextAttempt({ ...first, uncertain: true }, choice, id).requestId, first.requestId)
    for (const other of [{ serviceId: 'x' }, { startAt: '2026-12-26T09:00:00.000Z' }]) {
      assert.notEqual(nextAttempt(first, { ...choice, ...other }, id).requestId, first.requestId)
    }
  })

  it('UUID v4 صالح بلا تكرار', () => {
    const ids = Array.from({ length: 200 }, newRequestId)
    for (const value of ids) {
      assert.match(value, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
    }
    assert.equal(new Set(ids).size, ids.length)
  })

  it('محاولة انقطع ردّها تُعرف من قائمة المواعيد بوقتها', () => {
    const attempt = { requestId: 'r', ...choice, uncertain: true }
    const list = (startAt: string) =>
      ({ timezone: TZ, lastServiceId: null, items: [{ id: 'b', startAt }] }) as PortalBookings
    assert.equal(findAttempt(list('2026-12-26T08:00:00Z'), attempt)?.id, 'b')
    assert.equal(findAttempt(list('2026-12-26T08:30:00Z'), attempt), undefined)
  })
})

describe('ما بعد فشل الحجز', () => {
  it('كل رمز إلى شاشته', () => {
    assert.equal(failureTarget({ status: 409, code: 'SLOT_TAKEN' }), 'time')
    for (const code of ['BOOKING_LIMIT', 'DAILY_LIMIT']) {
      assert.equal(failureTarget({ status: 409, code }), 'home')
    }
    assert.equal(failureTarget({ status: 503, code: 'BOOKING_DISABLED' }), 'home')
    assert.equal(failureTarget({ status: 404 }), 'service')
    assert.equal(failureTarget({ status: 401 }), 'session')
    assert.equal(failureTarget({ status: 403 }), 'session')
    for (const status of [0, 400, 429, 500, 503]) {
      assert.equal(failureTarget({ status }), 'retry', String(status))
    }
  })

  it('مجهول المصير: بلا رد أو فشل خادم، لا رفض صريح', () => {
    for (const status of [0, 500, 502, 504]) assert.equal(isUncertain({ status }), true)
    assert.equal(isUncertain({ status: 429 }), false)
    assert.equal(isUncertain({ status: 409, code: 'SLOT_TAKEN' }), false)
    assert.equal(isUncertain({ status: 503, code: 'BOOKING_DISABLED' }), false)
  })
})
