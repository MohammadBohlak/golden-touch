import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  customersLabel,
  nextAnnouncement,
  reachLabel,
  searchCustomers,
} from '../app/utils/announcements.ts'

describe('customersLabel', () => {
  for (const [count, text] of [
    [1, 'زبون واحد'],
    [2, 'زبونين'],
    [3, '3 زبائن'],
    [11, '11 زبوناً'],
    [43, '43 زبوناً'],
    [100, '100 زبون'],
    [105, '105 زبائن'],
  ] as const) {
    it(`${count}`, () => assert.equal(customersLabel(count), text))
  }
})

describe('reachLabel', () => {
  const of = (...push: boolean[]) => push.map((p) => ({ push: p }))
  it('يفرّق بين الهاتف والصفحة', () => {
    assert.equal(reachLabel(of(true, false, false)), '1 على الهاتف، والبقية في صفحتهم')
    assert.equal(reachLabel(of(true, true)), 'على الهاتف وفي الصفحة')
    assert.match(reachLabel(of(false)), /ولا أحد منهم/)
  })
})

describe('searchCustomers', () => {
  const list = [
    { id: '1', name: 'أحمد خالد', phone: '0991234567', push: true },
    { id: '2', name: 'ليث', phone: null, push: false },
  ]
  const found = (query: string) => searchCustomers(list, query).map((c) => c.id)
  it('بالاسم دون همزات، وبجزء من الهاتف بأي أرقام', () => {
    assert.deepEqual(found('احمد'), ['1'])
    assert.deepEqual(found('٢٣٤٥'), ['1'])
    assert.deepEqual(found('099 123'), ['1'])
  })
  it('الفراغ يعيد الكل، ورقم قصير لا يطابق الهواتف', () => {
    assert.deepEqual(found('  '), ['1', '2'])
    assert.deepEqual(found('09'), [])
  })
})

describe('nextAnnouncement: لا إرسال مرتين', () => {
  const content = { title: 'عطلة', body: 'غداً', audience: 'ALL' as const }
  it('إعادة المحاولة بالمحتوى نفسه تحمل المعرّف نفسه', () => {
    const first = nextAnnouncement(null, content, () => 'a')
    assert.deepEqual(first, { ...content, requestId: 'a' })
    assert.equal(nextAnnouncement(first, { ...content }, () => 'b').requestId, 'a')
  })
  it('تعديل النص أو المستلمين إشعار جديد', () => {
    const first = nextAnnouncement(null, content, () => 'a')
    assert.equal(nextAnnouncement(first, { ...content, body: 'x' }, () => 'b').requestId, 'b')
    const selected = { ...content, audience: 'SELECTED' as const, customerIds: ['1'] }
    assert.equal(nextAnnouncement(first, selected, () => 'b').requestId, 'b')
  })
})
