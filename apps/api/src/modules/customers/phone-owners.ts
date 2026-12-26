import { ConflictException } from '@nestjs/common'

export interface PhoneOwner {
  id: string
  name: string
}

/** 409 بأسماء أصحاب الرقم: تعرض الواجهة الاختيار ثم تعيد الإرسال بموافقة صريحة */
export function phoneDuplicateError(owners: PhoneOwner[]): ConflictException {
  const names = owners.map((o) => `"${o.name}"`).join('، ')
  return new ConflictException({
    message: `رقم الهاتف مسجّل مسبقاً ${owners.length > 1 ? 'للزبائن' : 'للزبون'} ${names}`,
    code: 'PHONE_DUPLICATE',
    data: { customers: owners },
  })
}
