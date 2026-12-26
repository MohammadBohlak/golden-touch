import { generatePortalToken, hashPortalToken, isPortalToken } from './portal.token'

describe('رمز جلسة الزبون', () => {
  it('صالح الصيغة ولا يتكرر', () => {
    const tokens = Array.from({ length: 200 }, generatePortalToken)
    expect(tokens.every(isPortalToken)).toBe(true)
    expect(new Set(tokens).size).toBe(tokens.length)
  })

  it('البصمة ثابتة ومختلفة عن الرمز', () => {
    const token = generatePortalToken()
    expect(hashPortalToken(token)).toBe(hashPortalToken(token))
    expect(hashPortalToken(token)).toMatch(/^[0-9a-f]{64}$/)
    expect(hashPortalToken(token)).not.toContain(token)
    // متجه معروف: يكشف أي تغيير في الخوارزمية (يُبطل كل الجلسات القائمة)
    expect(hashPortalToken('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    )
  })

  it.each([undefined, null, 5, '', 'abc', 'a'.repeat(42), 'a'.repeat(44), `${'a'.repeat(42)}!`])(
    'يرفض %p',
    (value) => {
      expect(isPortalToken(value)).toBe(false)
    },
  )
})
