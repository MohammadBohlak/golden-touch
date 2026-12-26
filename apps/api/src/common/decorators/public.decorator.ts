import { SetMetadata } from '@nestjs/common'

export const IS_PUBLIC_KEY = 'isPublic'
/** مسار لجلسة الزبون لا للطاقم — يُضبط عبر @CustomerRoute() فقط (modules/portal) */
export const IS_CUSTOMER_KEY = 'isCustomerRoute'

/** يستثني المسار من JwtAuthGuard العام */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true)
