import { isIP } from 'node:net'

/**
 * عنوان الزائر الذي يعتمد عليه حدّ المحاولات في الـ API.
 *
 * `X-Forwarded-For` لا يُوثق به: على Render يُضاف العنوان الحقيقي إلى ما أرسله الزائر بدل أن يستبدله،
 * فالقيمة الأولى من كتابته ويتجاوز بها حدّ محاولات الدخول. `trustedHeader` ترويسة يكتبها وسيط
 * الاستضافة ويستبدل ما أرسله الزائر (على Render: `cf-connecting-ip`)، وتُضبط حيث يوجد هذا الوسيط فقط.
 * بدونها (محلياً) أو عند غيابها يُستعمل عنوان الاتصال نفسه.
 */
export function resolveClientIp(
  header: string | string[] | undefined,
  socketAddress: string | undefined,
): string {
  const candidate = typeof header === 'string' ? header.trim() : ''
  if (isIP(candidate)) return candidate
  return socketAddress || '0.0.0.0'
}
