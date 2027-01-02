import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { PortalNotifications } from '../app/types/api.ts'
import {
  isStopWord,
  unreadLabel,
  withFreshPage,
  withOlderPage,
  withRead,
} from '../app/utils/portal-inbox.ts'

const page = (ids: string[], next: string | null = null, unread = 0): PortalNotifications => ({
  items: ids.map((id) => ({
    id,
    type: 'ANNOUNCEMENT',
    title: id,
    body: '',
    url: '/book/notifications',
    createdAt: '2027-01-02T10:00:00.000Z',
    read: false,
  })),
  unread,
  next,
})
const ids = (list: PortalNotifications) => list.items.map((i) => i.id).join('')

describe('withFreshPage: تحديث لا يضيّع ما حُمّل من الأقدم', () => {
  it('أول جلب: الصفحة كما هي', () => {
    assert.equal(ids(withFreshPage(null, page(['a', 'b']))), 'ab')
  })
  it('وصل جديد: يظهر أولاً ويبقى الأقدم ومؤشره، والعدد من الرد', () => {
    const result = withFreshPage(
      page(['c', 'b', 'a', 'z', 'y'], 'old', 1),
      page(['d', 'c', 'b'], 'n', 2),
    )
    assert.equal(ids(result), 'dcbazy')
    assert.equal(result.next, 'old')
    assert.equal(result.unread, 2)
  })
  it('المسحوب يغيب من الصفحة الأولى', () => {
    assert.equal(
      ids(withFreshPage(page(['c', 'b', 'a', 'z'], 'old'), page(['c', 'a', 'z'], 'n'))),
      'caz',
    )
  })
  it('وصل أكثر من صفحة: لا تُلصق قائمة ناقصة من وسطها', () => {
    const result = withFreshPage(page(['c', 'b', 'a'], 'old'), page(['i', 'h', 'g'], 'n'))
    assert.equal(ids(result), 'ihg')
    assert.equal(result.next, 'n')
  })
  it('لا أقدم على الخادم: الصفحة هي كل شيء', () => {
    assert.equal(ids(withFreshPage(page(['b', 'a', 'z'], 'old'), page(['b'], null))), 'b')
    assert.equal(ids(withFreshPage(page(['b', 'a']), page([]))), '')
  })
  it('لم يُحمَّل أقدم: مؤشر الصفحة الجديدة', () => {
    assert.equal(withFreshPage(page(['b', 'a'], 'old'), page(['b', 'a'], 'n')).next, 'n')
  })
})

describe('withOlderPage', () => {
  it('تُضاف في الآخر بلا تكرار، والعدد والمؤشر من الرد', () => {
    const result = withOlderPage(page(['c', 'b'], 'n', 5), page(['b', 'a'], null, 4))
    assert.equal(ids(result), 'cba')
    assert.deepEqual([result.next, result.unread], [null, 4])
  })
})

describe('withRead', () => {
  it('يغيّر المطلوب وحده، والعدد لا ينزل عن الصفر', () => {
    const result = withRead(page(['b', 'a'], 'n', 0), ['a'], true, -1)
    assert.deepEqual(
      result.items.map((i) => i.read),
      [false, true],
    )
    assert.equal(result.unread, 0)
    assert.equal(result.next, 'n')
  })
  it('التراجع يعيد الحال', () => {
    const before = page(['b', 'a'], null, 2)
    assert.deepEqual(withRead(withRead(before, ['b'], true, 1), ['b'], false, 2), before)
  })
})

describe('unreadLabel: صيغة العدد العربية', () => {
  for (const [count, text] of [
    [0, 'لا جديد'],
    [1, 'إشعار واحد غير مقروء'],
    [2, 'إشعاران غير مقروءين'],
    [3, '3 إشعارات غير مقروءة'],
    [10, '10 إشعارات غير مقروءة'],
    [11, '11 إشعاراً غير مقروء'],
    [100, '100 إشعار غير مقروء'],
    [103, '103 إشعارات غير مقروءة'],
  ] as const) {
    it(`${count}`, () => assert.equal(unreadLabel(count), text))
  }
})

describe('كلمة إيقاف الإشعارات', () => {
  it('تُقبل بلا همزة وبمسافات، ولا يُقبل غيرها ولا جزء منها', () => {
    for (const ok of ['إيقاف', 'ايقاف', ' إيقاف ']) assert.ok(isStopWord(ok), ok)
    for (const no of ['', undefined, 'إيقا', 'أوقف', 'إيقاف الإشعارات']) assert.ok(!isStopWord(no))
  })
})
