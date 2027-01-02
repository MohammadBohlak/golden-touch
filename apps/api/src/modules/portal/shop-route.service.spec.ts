import { Logger } from '@nestjs/common'
import type { AppConfig } from '../../config/app-config'
import type { SettingsService } from '../settings/settings.service'
import { ShopRouteService } from './shop-route.service'

const VISITOR = { latitude: 33.500123, longitude: 36.292456 }
const service = () =>
  new ShopRouteService(
    { get: async () => ({ latitude: 33.5138, longitude: 36.2765 }) } as unknown as SettingsService,
    {
      contactEmail: 'a@b.test',
      routingBaseUrl: 'https://r.test',
      publicUrl: 'https://shop.test',
    } as AppConfig,
  )

describe('ShopRouteService', () => {
  const logged: unknown[] = []
  beforeEach(() => {
    logged.length = 0
    for (const level of ['log', 'warn', 'error', 'debug', 'verbose'] as const) {
      jest.spyOn(Logger.prototype, level).mockImplementation((...args) => void logged.push(args))
    }
  })
  afterEach(() => jest.restoreAllMocks())

  it('موضع الزبون لا يظهر في السجل ولا في الخطأ، ولو حملته رسالة fetch', async () => {
    jest.spyOn(global, 'fetch').mockImplementation(async (url) => {
      throw new TypeError(`fetch failed ${String(url)}`)
    })
    const error = (await service()
      .toShop(VISITOR, 'foot')
      .catch((e: unknown) => e)) as Error
    const text = JSON.stringify(logged) + error.message + error.stack
    expect(text).toContain('Routing failed: TypeError')
    expect(text).not.toMatch(/33\.5001|36\.2924/)
  })

  it('يعرّف التطبيق بنفسه، وبمهلة، وبلا تحويل إلى عنوان آخر', async () => {
    const upstream = jest.spyOn(global, 'fetch').mockResolvedValue(new Response('{}'))
    await expect(service().toShop(VISITOR, 'car')).rejects.toThrow('تعذّر رسم الطريق')
    expect(upstream.mock.calls[0]?.[1]).toMatchObject({
      redirect: 'error',
      signal: expect.any(AbortSignal),
      headers: { 'user-agent': 'GoldenTouch/1.0 (+https://shop.test)' },
    })
  })
})
