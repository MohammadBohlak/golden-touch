import { registerDecorator, ValidationOptions } from 'class-validator'
import { isDialablePhone } from '../../modules/portal/registration.policy'

/** رقم هاتف كامل معروف الدولة (0… أو 963… أو +… أو 00…)، بالأرقام العربية أو اللاتينية */
export function IsDialablePhone(options?: ValidationOptions) {
  return (target: object, propertyName: string) => {
    registerDecorator({
      name: 'isDialablePhone',
      target: target.constructor,
      propertyName,
      options: { message: 'رقم الهاتف غير صالح', ...options },
      validator: { validate: (value: unknown) => isDialablePhone(value) },
    })
  }
}
