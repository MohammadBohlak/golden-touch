import { Body, Controller, Delete, Get, HttpCode, Post, Req, Res } from '@nestjs/common'
import {
  ApiConflictResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger'
import { Throttle } from '@nestjs/throttler'
import type { Request, Response } from 'express'
import { Public } from '../../common/decorators/public.decorator'
import { AppConfig } from '../../config/app-config'
import { SubscribeDto, UnsubscribeDto } from '../push/dto/push.dto'
import { CustomerPushService } from './customer-push.service'
import { CurrentPortal, CustomerRoute } from './customer-route.decorator'
import { CreateRegistrationDto, CustomerLoginDto, RegistrationDto } from './dto/portal.dto'
import { RouteDto } from './dto/route.dto'
import { PortalService } from './portal.service'
import { PortalSession, PortalSessionService } from './portal-session.service'
import { ShopRouteService } from './shop-route.service'
import { clearedPortalCookie, PORTAL_COOKIE, portalCookie } from './portal.session'

/** معتدل: مشتركو شبكة موبايل واحدة قد يظهرون بعنوان واحد. ومعه سقف عام للمعلّق في الخدمة */
const REGISTER_LIMIT = { default: { limit: 10, ttl: 10 * 60_000 } }
/** لكل عنوان، وفوقه حدّ لكل هاتف في CustomerLoginService */
const LOGIN_LIMIT = { default: { limit: 10, ttl: 60_000 } }
/** لكل عنوان، وفوقه سقف عام للموقع كله في ShopRouteService */
const ROUTE_LIMIT = { default: { limit: 10, ttl: 60_000 } }
const ME_SHAPE =
  '{ name, phone, status, rejectReason?, whatsapp? } — rejectReason للمرفوض وحده، وwhatsapp للمعلّق وحده وحين يحدّد المدير رقماً'

/** كما أرسله المتصفح: قيمة غير موثوقة */
const cookieOf = (req: Request) =>
  (req.cookies as Record<string, unknown> | undefined)?.[PORTAL_COOKIE]

/** بوابة الزبون (docs/CUSTOMER_PORTAL_PLAN.md): بلا مال، وبلا أي إشارة إلى أن الهاتف مسجّل مسبقاً */
@ApiTags('portal')
@Controller('portal')
export class PortalController {
  constructor(
    private readonly portal: PortalService,
    private readonly sessions: PortalSessionService,
    private readonly customerPush: CustomerPushService,
    private readonly routes: ShopRouteService,
    private readonly config: AppConfig,
  ) {}

  @Public()
  @Get('info')
  @ApiOperation({ summary: 'اسم الصالون وموقعه وهل البوابة مفتوحة' })
  @ApiOkResponse({
    description:
      '{ shopName, enabled, location: { latitude, longitude } | null, contactEmail } — contactEmail null = رسم الطريق غير متاح',
  })
  info() {
    return this.portal.info()
  }

  @Public()
  @Post('route')
  @HttpCode(200)
  @Throttle(ROUTE_LIMIT)
  @ApiOperation({
    summary: 'الطريق من موضع الزائر إلى الصالون',
    description: 'POST كي لا يدخل الموضع سجلّ الروابط، ولا يُحفظ. الوجهة موقع الصالون دائماً.',
  })
  @ApiOkResponse({
    description: '{ distance (متر), duration (ثانية), points: [[latitude, longitude], …] }',
  })
  @ApiNotFoundResponse({ description: 'لم يُحدَّد موقع الصالون' })
  @ApiUnprocessableEntityResponse({ description: 'بعيد جداً، أو لا طريق يصل' })
  @ApiTooManyRequestsResponse({ description: 'محاولات كثيرة من هذا العنوان' })
  @ApiServiceUnavailableResponse({ description: 'خدمة المسارات مشغولة أو متعطلة أو غير مضبوطة' })
  route(@Body() dto: RouteDto) {
    return this.routes.toShop(dto, dto.mode)
  }

  @Public()
  @Post('registrations')
  @HttpCode(200)
  @Throttle(REGISTER_LIMIT)
  @ApiOperation({
    summary: 'تقديم طلب تسجيل — يضع جلسة الزبون في كوكي httpOnly',
    description: 'جهاز له طلب قائم يستلم حالته بلا إنشاء طلب ثانٍ.',
  })
  @ApiOkResponse({ description: ME_SHAPE })
  @ApiTooManyRequestsResponse({ description: 'محاولات كثيرة' })
  @ApiServiceUnavailableResponse({ description: 'البوابة مغلقة أو بلغت الطلبات المعلّقة سقفها' })
  async register(
    @Body() dto: CreateRegistrationDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { me, token } = await this.portal.register(dto, cookieOf(req))
    // الرمز في الكوكي وحده — لا يدخل جسم الاستجابة أبداً
    if (token) res.cookie(PORTAL_COOKIE, token, portalCookie(this.config.isProduction))
    return me
  }

  @Public()
  @Post('login')
  @HttpCode(200)
  @Throttle(LOGIN_LIMIT)
  @ApiOperation({
    summary: 'دخول الزبون بهاتفه وكلمة مروره — يضع جلسته في كوكي httpOnly',
    description: 'يعمل والتسجيل مغلق. الخطأ واحد لهاتف غير مسجّل ولكلمة مرور خاطئة.',
  })
  @ApiOkResponse({ description: ME_SHAPE })
  @ApiUnauthorizedResponse({ description: 'بيانات الدخول غير صحيحة' })
  @ApiTooManyRequestsResponse({ description: 'محاولات كثيرة من هذا العنوان أو لهذا الهاتف' })
  async login(
    @Body() dto: CustomerLoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { me, token } = await this.portal.login(dto, cookieOf(req))
    res.cookie(PORTAL_COOKIE, token, portalCookie(this.config.isProduction))
    return me
  }

  @CustomerRoute()
  @Get('me')
  @ApiOperation({ summary: 'حالة طلب هذا الجهاز (ويجدّد مدة الجلسة)' })
  @ApiOkResponse({ description: ME_SHAPE })
  me(
    @CurrentPortal() session: PortalSession,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    res.cookie(PORTAL_COOKIE, cookieOf(req), portalCookie(this.config.isProduction))
    return this.portal.me(session)
  }

  @CustomerRoute()
  @Post('me/resubmit')
  @HttpCode(200)
  @Throttle(REGISTER_LIMIT)
  @ApiOperation({ summary: 'تعديل طلب مرفوض وإعادة إرساله' })
  @ApiOkResponse({ description: ME_SHAPE })
  @ApiConflictResponse({ description: 'الطلب ليس مرفوضاً' })
  @ApiServiceUnavailableResponse({ description: 'البوابة مغلقة أو بلغت الطلبات المعلّقة سقفها' })
  resubmit(@CurrentPortal() session: PortalSession, @Body() dto: RegistrationDto) {
    return this.portal.resubmit(session, dto)
  }

  @CustomerRoute()
  @Post('logout')
  @HttpCode(200)
  @ApiOperation({ summary: 'الخروج من البوابة على هذا الجهاز وإبطال رمزه' })
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    await this.sessions.close(cookieOf(req))
    res.clearCookie(PORTAL_COOKIE, clearedPortalCookie(this.config.isProduction))
    return { success: true }
  }

  @CustomerRoute()
  @Get('push/public-key')
  @ApiOperation({ summary: 'مفتاح VAPID العام لاشتراك متصفح الزبون' })
  @ApiServiceUnavailableResponse({ description: 'البوابة مغلقة أو مفاتيح الإشعارات غير مضبوطة' })
  pushKey(@CurrentPortal() session: PortalSession) {
    return this.customerPush.publicKey(session)
  }

  @CustomerRoute()
  @Post('push/subscriptions')
  @HttpCode(200)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiOperation({
    summary: 'إشعار هذا الجهاز بنتيجة طلبه ثم بتغيّر مواعيده (اشتراك واحد لكل جهاز)',
  })
  @ApiConflictResponse({ description: 'أُوقف الوصول أو انتهت الجلسة أثناء الطلب' })
  @ApiServiceUnavailableResponse({ description: 'البوابة مغلقة أو مفاتيح الإشعارات غير مضبوطة' })
  subscribePush(@CurrentPortal() session: PortalSession, @Body() dto: SubscribeDto) {
    return this.customerPush.subscribe(session, dto)
  }

  @CustomerRoute()
  @Delete('push/subscriptions')
  @HttpCode(200)
  @ApiOperation({ summary: 'إيقاف إشعارات هذا الجهاز (يعمل والبوابة مغلقة)' })
  unsubscribePush(@CurrentPortal() session: PortalSession, @Body() dto: UnsubscribeDto) {
    return this.customerPush.unsubscribe(session, dto.endpoint)
  }
}
