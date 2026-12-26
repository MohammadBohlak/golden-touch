import assert from 'node:assert/strict'
import { it } from 'node:test'
import { loginError, loginKind, safeRedirect } from '../app/utils/login.ts'

it('الرقم بقاعدة الهاتف، والبريد بقاعدة البريد', () => {
  for (const phone of ['0991234567', '٠٩٩١٢٣٤٥٦٧', ' +963 991 234 567 ', '00963991234567']) {
    assert.equal(loginKind(phone), 'phone', phone)
    assert.equal(loginError(phone), null, phone)
  }
  for (const email of ['admin@shop.com', ' Name.X@mail.co ', '0991234567@mail.com']) {
    assert.equal(loginKind(email), 'email', email)
    assert.equal(loginError(email), null, email)
  }
})

it('رسالة الخطأ حسب ما كُتب', () => {
  assert.match(loginError('  ')!, /رقم الهاتف مطلوب/)
  for (const value of ['0991', '991234567', 'أحمد', '------']) {
    assert.match(loginError(value)!, /اكتب الرقم كاملاً/, value)
  }
  for (const value of ['admin', 'admin@', '@shop.com', 'a b@shop.com', 'admin@shop']) {
    assert.match(loginError(value)!, /البريد الإلكتروني غير صالح/, value)
  }
})

it('الوجهة بعد الدخول داخل الموقع فقط', () => {
  assert.equal(safeRedirect('/bookings?date=x'), '/bookings?date=x')
  const outside = [
    '//evil.test',
    'https://evil.test',
    '/\\evil.test',
    '/\t/evil.test',
    '/\n/evil.test',
  ]
  for (const value of [...outside, undefined, ['/x']]) {
    assert.equal(safeRedirect(value), '/')
  }
})
