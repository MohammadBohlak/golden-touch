import type { CookieOptions } from 'express'

/** كوكي الزبون مستقل عن كوكي الطاقم: يجتمعان على جهاز واحد ولا يحلّ أحدهما محل الآخر */
export const PORTAL_COOKIE = 'customer_token'
/** جلسة لم تُستعمل هذه المدة تنتهي؛ كل زيارة تجدّدها */
export const SESSION_MAX_IDLE_DAYS = 365
export const DAY_MS = 86_400_000

const base = (secure: boolean): CookieOptions => ({
  httpOnly: true,
  sameSite: 'lax',
  secure,
  path: '/',
})

export const portalCookie = (secure: boolean): CookieOptions => ({
  ...base(secure),
  maxAge: SESSION_MAX_IDLE_DAYS * DAY_MS,
})

export const clearedPortalCookie = base
