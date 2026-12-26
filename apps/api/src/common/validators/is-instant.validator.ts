import { registerDecorator, ValidationOptions } from 'class-validator'

const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/

export const isInstant = (value: unknown): value is string =>
  typeof value === 'string' && INSTANT.test(value) && !Number.isNaN(Date.parse(value))

/**
 * لحظة كاملة بمنطقتها الزمنية. `IsISO8601` وحده يقبل `2026-W52-1` فتصير Date تالفة (خطأ 500)،
 * ويقبل وقتاً بلا منطقة فيُفسَّر بتوقيت الخادم.
 */
export function IsInstant(options?: ValidationOptions) {
  return (target: object, propertyName: string) => {
    registerDecorator({
      name: 'isInstant',
      target: target.constructor,
      propertyName,
      options: { message: 'الوقت غير صالح', ...options },
      validator: { validate: isInstant },
    })
  }
}
