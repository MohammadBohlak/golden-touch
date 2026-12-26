import { createHash, randomBytes } from 'node:crypto'

/** 32 بايت عشوائية = 256 بت: لا تُخمَّن، فيكفي SHA-256 بلا ملح ولا bcrypt */
const TOKEN_BYTES = 32
/** طول 32 بايت بترميز base64url بلا حشو */
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/

/** رمز جلسة الزبون: يُرسَل في الكوكي مرة واحدة ولا يُحفظ ولا يُسجَّل */
export function generatePortalToken(): string {
  return randomBytes(TOKEN_BYTES).toString('base64url')
}

/** البصمة المحفوظة في القاعدة: تسرّب الجدول لا يكشف جلسات صالحة */
export function hashPortalToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

/** يرفض قيم الكوكي العشوائية قبل أي استعلام */
export function isPortalToken(value: unknown): value is string {
  return typeof value === 'string' && TOKEN_PATTERN.test(value)
}
