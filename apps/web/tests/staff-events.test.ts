import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { NewStaffEvents, StaffEvent } from '../app/types/api.ts'
import { activityTitle, customerActivity, lastEventAt } from '../app/utils/staff-events.ts'

const event = (booking: string, startAt: string, minute: number, cancelled = false) =>
  ({
    id: `${booking}-${minute}`,
    type: cancelled ? 'CUSTOMER_BOOKING_CANCELLED' : 'CUSTOMER_BOOKING_CREATED',
    createdAt: `2026-12-24T10:0${minute}:00.000Z`,
    booking: { id: booking, startAt },
  }) as StaffEvent
const list = (...items: StaffEvent[]): NewStaffEvents => ({ items, total: items.length })
const LATE = '2026-12-27T10:00:00.000Z'
const SOON = '2026-12-25T10:00:00.000Z'

describe('شريط حجوزات الزبائن', () => {
  it('الأقرب موعداً أولاً مهما كان ترتيب الأحداث', () => {
    const rows = customerActivity(list(event('a', LATE, 1), event('b', SOON, 2)))
    assert.deepEqual(
      rows.map((r) => r.booking.id),
      ['b', 'a'],
    )
  })

  it('حجز ثم إلغاء: صف واحد ملغى', () => {
    const rows = customerActivity(list(event('a', LATE, 1), event('a', LATE, 2, true)))
    assert.deepEqual([rows.length, rows[0]!.cancelled], [1, true])
  })

  it('العنوان حسب المحتوى، و«+» حين يبقى غيره', () => {
    const [created, cancelled] = [event('a', LATE, 1), event('b', SOON, 2, true)]
    const title = (more: boolean, ...items: StaffEvent[]) =>
      activityTitle(customerActivity(list(...items)), more)
    assert.equal(title(false, created), 'حجوزات جديدة من الزبائن (1)')
    assert.equal(title(false, cancelled), 'مواعيد ألغاها الزبائن (1)')
    assert.equal(title(true, created, cancelled), 'حجوزات وإلغاءات من الزبائن (2+)')
  })

  it('يُعلَّم حتى آخر حدث وصل، لا آخر موعد', () => {
    assert.equal(
      lastEventAt(list(event('a', LATE, 1), event('b', SOON, 2))),
      '2026-12-24T10:02:00.000Z',
    )
    assert.equal(lastEventAt(list()), null)
    assert.equal(lastEventAt(null), null)
    assert.deepEqual(customerActivity(null), [])
  })
})
