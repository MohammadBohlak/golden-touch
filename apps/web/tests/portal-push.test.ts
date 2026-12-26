import assert from 'node:assert/strict'
import { afterEach, describe, it } from 'node:test'
import { subscribeBrowser } from '../app/utils/push-browser.ts'

describe('subscribeBrowser: اشتراك واحد للمتصفح', () => {
  const real = Object.getOwnPropertyDescriptor(globalThis, 'navigator')!
  afterEach(() => Object.defineProperty(globalThis, 'navigator', real))

  /** متصفح وهمي: `key` = مفتاح الاشتراك القائم أو null */
  function browser(key: string | null) {
    const log: string[] = []
    const make = (endpoint: string, value: string) => ({
      options: { applicationServerKey: new Uint8Array(Buffer.from(value, 'base64url')).buffer },
      toJSON: () => ({ endpoint, keys: { p256dh: 'p', auth: 'a' }, expirationTime: null }),
      unsubscribe: async () => log.push('unsubscribe'),
    })
    const pushManager = {
      getSubscription: async () => (key ? make('old', key) : null),
      subscribe: async (options: { applicationServerKey: Uint8Array }) => {
        log.push('subscribe')
        return make('new', Buffer.from(options.applicationServerKey).toString('base64url'))
      },
    }
    const serviceWorker = { register: async () => {}, ready: Promise.resolve({ pushManager }) }
    Object.defineProperty(globalThis, 'navigator', {
      value: { serviceWorker },
      configurable: true,
    })
    return log
  }

  it('القائم بالمفتاح نفسه يُستعمل كما هو، فلا ينقطع إشعار الطاقم على الجهاز', async () => {
    const log = browser('AQID')
    assert.deepEqual(await subscribeBrowser('AQID'), {
      endpoint: 'old',
      keys: { p256dh: 'p', auth: 'a' },
    })
    assert.deepEqual(log, [])
  })

  it('لا اشتراك، أو مفتاح الخادم تغيّر: اشتراك جديد', async () => {
    let log = browser(null)
    assert.equal((await subscribeBrowser('AQID')).endpoint, 'new')
    assert.deepEqual(log, ['subscribe'])
    log = browser('AQIE')
    assert.equal((await subscribeBrowser('AQID')).endpoint, 'new')
    assert.deepEqual(log, ['unsubscribe', 'subscribe'])
  })
})
