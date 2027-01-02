import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { PortalMe } from '../app/types/api.ts'
import {
  approvalRequestLink,
  isDialablePhone,
  isPortalPath,
  isPortalRequest,
  PORTAL_NAME_PATTERN,
  portalView,
} from '../app/utils/portal.ts'

const me = (over: Partial<PortalMe> = {}): PortalMe => ({
  name: 'أحمد العلي',
  phone: '0991234567',
  status: 'PENDING',
  ...over,
})
const info = { shopName: 'Golden Touch', enabled: true, location: null, contactEmail: null }

describe('حدود البوابة', () => {
  it('/book وما تحتها فقط — لا /bookings', () => {
    for (const path of ['/book', '/book/', '/book/x']) assert.equal(isPortalPath(path), true, path)
    for (const path of ['/', '/bookings', '/bookings/new', '/booking', '/login', '/x/book']) {
      assert.equal(isPortalPath(path), false, path)
    }
  })

  it('401 لا يوجّه إلى /login في مسارات الزبون وحدها', () => {
    assert.equal(isPortalRequest('/portal/me'), true)
    assert.equal(isPortalRequest('/api/portal/me'), true)
    for (const url of ['/bookings', '/api/registrations', '/settings?x=portal']) {
      assert.equal(isPortalRequest(url), false, url)
    }
  })
})

describe('isDialablePhone (مرآة الـ API)', () => {
  it('يقبل كل صيغ الرقم الكامل وبالأرقام العربية', () => {
    for (const phone of [
      '0991234567',
      '٠٩٩١٢٣٤٥٦٧',
      '۰۹۹۱۲۳۴۵۶۷',
      '0991 234-567',
      '963991234567',
      '+963 991 234 567',
      '00963991234567',
      '0112345678',
      '+971501234567',
    ]) {
      assert.equal(isDialablePhone(phone), true, phone)
    }
  })

  it('يرفض الناقص ومجهول الدولة والصفر بعد المفتاح', () => {
    for (const phone of [
      '',
      '991234567',
      '099123',
      '099123456',
      '09912345678',
      '+9630991234567',
      '------',
      'هاتف 0991234567',
    ]) {
      assert.equal(isDialablePhone(phone), false, phone)
    }
  })
})

it('الاسم: حروف بلا روابط ولا رموز اتجاه', () => {
  for (const name of ['أحمد', "O'Neil", 'محمّد علي 2', 'عبد-الله']) {
    assert.equal(PORTAL_NAME_PATTERN.test(name), true, name)
  }
  for (const name of ['123', 'http://x.co', 'أحمد\u202Eعلي', '<b>', '..']) {
    assert.equal(PORTAL_NAME_PATTERN.test(name), false, name)
  }
})

describe('زر واتساب', () => {
  it('رابط صحيح لكل صيغ الرقم، والرسالة مرمَّزة كاملة', () => {
    for (const whatsapp of ['0955555555', '963955555555', '+963955555555', '00963955555555']) {
      const link = new URL(approvalRequestLink(me({ whatsapp }), 'صالون & شركاه')!)
      assert.equal(link.origin + link.pathname, 'https://wa.me/963955555555', whatsapp)
      assert.deepEqual([...link.searchParams.keys()], ['text'])
      assert.equal(
        link.searchParams.get('text'),
        'مرحباً، أنا أحمد العلي. قدّمت طلب تسجيل في صالون & شركاه برقم 0991234567، وأرجو قبول طلبي.',
      )
    }
  })

  it('يغيب بلا رقم', () => {
    assert.equal(approvalRequestLink(me(), 'x'), null)
  })
})

describe('الشاشة المعروضة', () => {
  it('الحالة أولاً، ولو أُغلقت البوابة أو فشل تحديث', () => {
    const views = {
      PENDING: 'pending',
      APPROVED: 'approved',
      REJECTED: 'rejected',
      REVOKED: 'revoked',
    }
    for (const [status, view] of Object.entries(views)) {
      const session = { me: me({ status: status as PortalMe['status'] }) }
      assert.equal(portalView({ session, info, failed: false }), view)
      assert.equal(portalView({ session, info: { ...info, enabled: false }, failed: true }), view)
      assert.equal(portalView({ session, info: null, failed: false }), view)
    }
  })

  it('بلا طلب: نموذج أو مغلقة؛ وقبل الجواب تحميل أو خطأ', () => {
    const none = { me: null }
    assert.equal(portalView({ session: none, info, failed: false }), 'form')
    assert.equal(
      portalView({ session: none, info: { ...info, enabled: false }, failed: false }),
      'closed',
    )
    assert.equal(portalView({ session: null, info, failed: false }), 'loading')
    assert.equal(portalView({ session: none, info: null, failed: true }), 'error')
    // نموذج يكتب فيه الزبون لا يختفي لأن تحديثاً في الخلفية فشل
    assert.equal(portalView({ session: none, info, failed: true }), 'form')
  })
})
