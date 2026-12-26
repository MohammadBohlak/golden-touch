import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  approveBody,
  differingName,
  NEW_CUSTOMER,
  ownerNames,
  REJECT_PRESETS,
} from '../app/utils/registrations.ts'

const owners = [
  { id: 'c1', name: 'محمد' },
  { id: 'c2', name: 'أحمد' },
]

describe('approveBody', () => {
  it('هاتف جديد: جسم فارغ بلا موافقة مسبقة على التكرار', () => {
    assert.deepEqual(approveBody([], ''), {})
    assert.deepEqual(approveBody([], NEW_CUSTOMER), {})
  })

  it('هاتف مسجّل: لا قبول بلا اختيار، والاختيار من المعروضين فقط', () => {
    assert.equal(approveBody(owners, ''), null)
    assert.equal(approveBody(owners, 'c9'), null)
    assert.deepEqual(approveBody(owners, 'c2'), { customerId: 'c2' })
    assert.deepEqual(approveBody(owners, NEW_CUSTOMER), { createNew: true })
  })
})

it('اعتماد اسم الزبون يُرسَل مع الربط وحده', () => {
  assert.deepEqual(approveBody(owners, 'c2', true), { customerId: 'c2', useRequestName: true })
  assert.deepEqual(approveBody(owners, NEW_CUSTOMER, true), { createNew: true })
  assert.deepEqual(approveBody([], '', true), {})
})

it('سؤال الاسم يظهر عند الربط باسم مختلف فقط', () => {
  assert.equal(differingName(owners, 'c2', 'أحمد محمد'), 'أحمد')
  assert.equal(differingName(owners, 'c2', ' أحمد '), null)
  assert.equal(differingName(owners, NEW_CUSTOMER, 'سامر'), null)
  assert.equal(differingName(owners, '', 'سامر'), null)
})

it('أسماء أصحاب الهاتف', () => {
  assert.equal(ownerNames(owners.slice(0, 1)), '«محمد»')
  assert.equal(ownerNames(owners), '«محمد» و«أحمد»')
})

it('الأسباب الجاهزة يقبلها الخادم (3–200)', () => {
  for (const reason of REJECT_PRESETS) assert.ok(reason.length >= 3 && reason.length <= 200)
})
