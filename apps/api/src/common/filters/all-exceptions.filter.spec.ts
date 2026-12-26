import type { ArgumentsHost } from '@nestjs/common'
import { Logger } from '@nestjs/common'
import { AllExceptionsFilter } from './all-exceptions.filter'

function statusOf(error: unknown): number {
  const json = jest.fn()
  const status = jest.fn(() => ({ json }))
  const host = { switchToHttp: () => ({ getResponse: () => ({ status }) }) }
  new AllExceptionsFilter().catch(error, host as unknown as ArgumentsHost)
  return (json.mock.calls[0] as [{ statusCode: number }])[0].statusCode
}

describe('AllExceptionsFilter', () => {
  beforeAll(() => jest.spyOn(Logger.prototype, 'error').mockImplementation())
  afterAll(() => jest.restoreAllMocks())

  it('محرف صفري في نص البحث مدخل غير صالح (400)', () => {
    const message = 'Raw query failed. Code: `22021`. Message: `invalid byte sequence: 0x00`'
    expect(statusOf(new Error(message))).toBe(400)
  })

  it('الخطأ المجهول يبقى 500', () => {
    expect(statusOf(new Error('x'))).toBe(500)
  })
})
