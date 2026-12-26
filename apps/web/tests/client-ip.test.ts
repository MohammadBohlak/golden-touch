import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { resolveClientIp } from '../server/utils/client-ip.ts'

describe('عنوان الزائر', () => {
  it('الترويسة الموثوقة أولاً (IPv4 وIPv6)', () => {
    assert.equal(resolveClientIp('203.0.113.7', '10.0.0.1'), '203.0.113.7')
    assert.equal(resolveClientIp('2001:db8::1', '10.0.0.1'), '2001:db8::1')
  })

  it('غيابها أو قيمة ليست عنواناً واحداً ← عنوان الاتصال', () => {
    for (const header of [undefined, '', 'x', '1.1.1.1, 2.2.2.2', ['1.1.1.1', '2.2.2.2']]) {
      assert.equal(resolveClientIp(header, '10.0.0.1'), '10.0.0.1')
    }
  })

  it('لا يعيد فراغاً أبداً: وإلا مرّت ترويسة الزائر', () => {
    assert.equal(resolveClientIp(undefined, undefined), '0.0.0.0')
  })
})
