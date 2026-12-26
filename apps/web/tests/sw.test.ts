import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, it } from 'node:test'
import { runInNewContext } from 'node:vm'

const ORIGIN = 'https://salon.test'
const source = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8')

type Listener = (event: Record<string, unknown>) => void

/** يشغّل sw.js الفعلي: push ثم نقر، ويعيد ما فُتح وما أُظهر */
async function clickAfterPush(payload: unknown, openPaths: string[] = []) {
  const listeners: Record<string, Listener> = {}
  const opened: string[] = []
  const focused: string[] = []
  const messages: unknown[] = []
  let shown: { title: string; data: unknown } | undefined
  const windows = openPaths.map((path) => ({
    url: ORIGIN + path,
    focus: () => focused.push(path),
    postMessage: (message: unknown) => {
      if (path === '/throws') throw new Error('closed')
      messages.push(message)
    },
  }))
  const self = {
    location: { origin: ORIGIN },
    addEventListener: (type: string, listener: Listener) => (listeners[type] = listener),
    registration: {
      showNotification: (title: string, options: { data: unknown }) =>
        (shown = { title, data: options.data }),
    },
    clients: {
      matchAll: () => Promise.resolve(windows),
      openWindow: (url: string) => opened.push(url),
    },
  }
  runInNewContext(source, { self, URL })
  const waits: unknown[] = []
  const waitUntil = (p: unknown) => waits.push(p)
  listeners.push!({ data: { json: () => payload }, waitUntil })
  listeners.notificationclick!({ notification: { close() {}, data: shown!.data }, waitUntil })
  await Promise.all(waits)
  return { title: shown!.title, opened, focused, messages }
}

describe('sw.js: وجهة النقر', () => {
  it('إشعار الموعد (بلا url): كما كان — إظهار أي نافذة، وإلا فتح /', async () => {
    assert.deepEqual((await clickAfterPush({ title: 'موعد' })).opened, ['/'])
    const open = await clickAfterPush({ title: 'موعد' }, ['/customers', '/'])
    assert.deepEqual([open.focused, open.opened], [['/customers'], []])
  })

  it('url داخلي: صفحته المفتوحة تُظهَر، وإلا تُفتح دون نقل نافذة أخرى', async () => {
    const payload = { title: 'طلب', url: '/registrations' }
    assert.deepEqual((await clickAfterPush(payload)).opened, ['/registrations'])
    const other = await clickAfterPush(payload, ['/bookings/new'])
    assert.deepEqual([other.focused, other.opened], [[], ['/registrations']])
    const same = await clickAfterPush(payload, ['/', '/registrations?tab=1'])
    assert.deepEqual([same.focused, same.opened], [['/registrations?tab=1'], []])
  })

  it('نتيجة الطلب للزبون: تفتح /book ولا تكتفي بنافذة لوحة الطاقم', async () => {
    const payload = { title: 'تم قبول تسجيلك', tag: 'registration-result', url: '/book' }
    const staff = await clickAfterPush(payload, ['/', '/bookings'])
    assert.deepEqual([staff.focused, staff.opened], [[], ['/book']])
    assert.deepEqual((await clickAfterPush(payload, ['/', '/book'])).focused, ['/book'])
  })

  it('حجز من زبون: يفتح يومه، وتطبيق الطاقم المفتوح على أي صفحة يُظهَر دون نقله', async () => {
    const payload = { title: 'حجز', tag: 'customer-booking-1', url: '/?date=2026-12-26' }
    assert.deepEqual((await clickAfterPush(payload)).opened, ['/?date=2026-12-26'])
    const open = await clickAfterPush(payload, ['/book', '/bookings/new'])
    assert.deepEqual([open.focused, open.opened], [['/bookings/new'], []])
  })

  it('صفحة الزبون ليست تطبيق الطاقم: إشعار الطاقم لا يكتفي بإظهارها', async () => {
    const payloads = [{ title: 'موعد' }, { title: 'حجز', url: '/?date=2026-12-26' }]
    for (const payload of payloads) {
      const result = await clickAfterPush(payload, ['/book'])
      assert.deepEqual([result.focused, result.opened.length], [[], 1])
    }
  })

  it('رابط خارجي أو غير صالح يُهمَل والإشعار يُعرض', async () => {
    const bad = [
      'https://evil.test',
      '//evil.test/x',
      '/\\evil.test',
      '/\t/evil.test',
      'javascript:alert(1)',
      'registrations',
      5,
      null,
    ]
    for (const url of bad) {
      const result = await clickAfterPush({ title: 'ط', url })
      assert.deepEqual([result.title, result.opened], ['ط', ['/']], String(url))
    }
  })
})

describe('sw.js: إبلاغ النوافذ المفتوحة', () => {
  it('كل نافذة تستلم رسالة فيها الوسم وحده، بلا اسم ولا محتوى', async () => {
    const payload = { title: 'حجز جديد من زبون', body: 'أحمد', tag: 'customer-booking-1' }
    const { messages, title } = await clickAfterPush(payload, ['/', '/customers'])
    const message = { type: 'push', tag: 'customer-booking-1' }
    assert.deepEqual(JSON.parse(JSON.stringify(messages)), [message, message])
    assert.equal(title, 'حجز جديد من زبون')
  })

  it('نافذة ترفض الرسالة لا تمنع عرض الإشعار', async () => {
    const result = await clickAfterPush({ title: 'ط', tag: 5 }, ['/throws'])
    assert.equal(result.title, 'ط')
  })
})
