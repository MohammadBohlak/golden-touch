/**
 * تمرير /api/** إلى الـ backend (NestJS) من نفس أصل الواجهة:
 * الكوكي httpOnly يعمل بلا CORS، وعنوان الـ API يُقرأ وقت التشغيل من runtimeConfig.
 */
export default defineEventHandler((event) => {
  const target = new URL(event.path, useRuntimeConfig(event).apiBaseUrl)

  return proxyRequest(event, target.toString(), {
    // تُكتب دائماً: وإلا مرّت القيمة التي أرسلها الزائر كما هي (انظر server/middleware/client-ip.ts)
    headers: { 'x-forwarded-for': event.context.clientIp },
  })
})
