import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common'
import { Prisma } from '@prisma/client'
import type { Response } from 'express'

export interface ErrorBody {
  statusCode: number
  message: string
  errors?: Record<string, string[]>
  /** رمز آلي للحالات التي تتطلّب تصرفاً خاصاً من الواجهة (مثل PHONE_DUPLICATE) */
  code?: string
  /** بيانات الحالة المرتبطة بـ code (مثلاً الزبائن المتطابقو الهاتف) */
  data?: Record<string, unknown>
}

const DEFAULT_MESSAGES: Record<number, string> = {
  400: 'الطلب غير صالح',
  401: 'يجب تسجيل الدخول أولاً',
  403: 'ليس لديك صلاحية للقيام بهذا الإجراء',
  404: 'العنصر المطلوب غير موجود',
  409: 'تعارض مع بيانات موجودة',
  413: 'حجم الطلب كبير جداً',
  429: 'محاولات كثيرة، يرجى الانتظار قليلاً ثم المحاولة مجدداً',
  500: 'حدث خطأ غير متوقع في الخادم',
}

const ARABIC = /[؀-ۿ]/

/**
 * حجز سبقه غيره إلى الوقت نفسه: خطأ قيد منع التداخل (23P01)، أو 40P01 (deadlock). إدراجان متزامنان
 * للوقت نفسه ينتظر كلٌّ منهما الآخر عند فحص القيد، فتُلغي PostgreSQL أحدهما بـ 40P01 وينجح الثاني.
 */
export function isBookingOverlapError(error: unknown): boolean {
  const text = error instanceof Error ? error.message : String(error)
  return /bookings_no_overlap|23P01|40P01/.test(text)
}

/** نصّ لا تخزّنه PostgreSQL (المحرف الصفري في البحث مثلاً): مدخل غير صالح لا عطل في الخادم */
export function isInvalidTextError(error: unknown): boolean {
  return error instanceof Error && /\b22021\b/.test(error.message)
}

/**
 * شكل موحّد لكل الأخطاء: { statusCode, message, errors? }
 * رسائل NestJS الإنجليزية الافتراضية تُستبدل برسائل عربية.
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name)

  catch(exception: unknown, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<Response>()
    const body = this.toBody(exception)
    if (body.statusCode >= 500) {
      this.logger.error(exception instanceof Error ? exception.stack : String(exception))
    }
    response.status(body.statusCode).json(body)
  }

  private toBody(exception: unknown): ErrorBody {
    if (exception instanceof HttpException) {
      const statusCode = exception.getStatus()
      const raw = exception.getResponse()
      const payload = typeof raw === 'string' ? { message: raw } : (raw as Record<string, unknown>)
      const rawMessage = Array.isArray(payload.message) ? payload.message[0] : payload.message
      const message =
        typeof rawMessage === 'string' && ARABIC.test(rawMessage)
          ? rawMessage
          : (DEFAULT_MESSAGES[statusCode] ?? DEFAULT_MESSAGES[500])
      const errors = payload.errors as Record<string, string[]> | undefined
      const code = typeof payload.code === 'string' ? payload.code : undefined
      const data =
        payload.data && typeof payload.data === 'object'
          ? (payload.data as Record<string, unknown>)
          : undefined
      return {
        statusCode,
        message,
        ...(errors ? { errors } : {}),
        ...(code ? { code } : {}),
        ...(code && data ? { data } : {}),
      }
    }

    if (isBookingOverlapError(exception)) {
      return { statusCode: HttpStatus.CONFLICT, message: 'هذا الموعد يتداخل مع حجز آخر' }
    }

    if (isInvalidTextError(exception)) {
      return { statusCode: HttpStatus.BAD_REQUEST, message: DEFAULT_MESSAGES[400] }
    }

    if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      switch (exception.code) {
        case 'P2002': {
          const fields = (exception.meta?.target as string[] | undefined) ?? []
          const message = 'هذه القيمة مستخدمة مسبقاً'
          return {
            statusCode: HttpStatus.CONFLICT,
            message,
            errors: fields.length
              ? Object.fromEntries(fields.map((f) => [f, [message]]))
              : undefined,
          }
        }
        case 'P2025':
          return { statusCode: HttpStatus.NOT_FOUND, message: DEFAULT_MESSAGES[404] }
        case 'P2003':
          return {
            statusCode: HttpStatus.CONFLICT,
            message: 'لا يمكن تنفيذ العملية لوجود بيانات مرتبطة بهذا العنصر',
          }
      }
    }

    // أخطاء قراءة الجسم (مثل 413) تصل من Express لا من Nest، فلها رمز حالة وليست HttpException
    const status = (exception as { status?: unknown } | null)?.status
    if (typeof status === 'number' && status >= 400 && status < 500) {
      return { statusCode: status, message: DEFAULT_MESSAGES[status] ?? DEFAULT_MESSAGES[400] }
    }

    return { statusCode: HttpStatus.INTERNAL_SERVER_ERROR, message: DEFAULT_MESSAGES[500] }
  }
}
