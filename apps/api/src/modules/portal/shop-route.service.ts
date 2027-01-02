import {
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common'
import { type Coordinates, distanceMeters, shopLocation } from '../../common/utils/geo'
import { AppConfig } from '../../config/app-config'
import { SettingsService } from '../settings/settings.service'
import {
  MAX_ROUTE_DISTANCE_M,
  parseRoute,
  RequestWindow,
  type RouteMode,
  routeUrl,
  type ShopRoute,
  UPSTREAM_LIMIT,
} from './shop-route.calc'

const TIMEOUT_MS = 8_000
const MSG_UNAVAILABLE = 'تعذّر رسم الطريق الآن، حاول بعد قليل'
const MSG_BUSY = 'طلبات كثيرة على رسم الطريق الآن، حاول بعد دقيقة'
const MSG_NO_ROUTE = 'لا يوجد طريق معروف من موضعك إلى الصالون'

/**
 * الطريق إلى الصالون من خدمة FOSSGIS. يمرّ بخادمنا كي لا ترى الخدمة عنوان الزبون، وكي يُضبط سقفها.
 * **موضع الزبون لا يُحفظ ولا يُسجَّل**، ولا يدخل رسالة أي خطأ.
 */
@Injectable()
export class ShopRouteService {
  private readonly logger = new Logger(ShopRouteService.name)
  private readonly window = new RequestWindow(UPSTREAM_LIMIT)

  constructor(
    private readonly settings: SettingsService,
    private readonly config: AppConfig,
  ) {}

  async toShop(from: Coordinates, mode: RouteMode): Promise<ShopRoute> {
    const shop = shopLocation(await this.settings.get())
    if (!shop) throw new NotFoundException('لم يُحدَّد موقع الصالون بعد')
    if (distanceMeters(from, shop) > MAX_ROUTE_DISTANCE_M) {
      throw new UnprocessableEntityException('أنت بعيد جداً عن الصالون لرسم الطريق')
    }
    if (!this.config.contactEmail) throw new ServiceUnavailableException(MSG_UNAVAILABLE)
    if (!this.window.take(Date.now())) throw new ServiceUnavailableException(MSG_BUSY)

    const route = parseRoute(
      await this.request(routeUrl(this.config.routingBaseUrl, from, shop, mode)),
    )
    if (route === 'no-route') throw new UnprocessableEntityException(MSG_NO_ROUTE)
    if (!route) {
      this.logger.warn('Routing: unusable response')
      throw new ServiceUnavailableException(MSG_UNAVAILABLE)
    }
    return route
  }

  /** الجسم كما هو: OSRM يرسل «لا طريق» بحالة 400، فلا يُكتفى بالحالة */
  private async request(url: string): Promise<unknown> {
    try {
      const response = await fetch(url, {
        signal: AbortSignal.timeout(TIMEOUT_MS),
        redirect: 'error',
        headers: { 'user-agent': this.userAgent },
      })
      return await response.json()
    } catch (error) {
      // الاسم وحده: رسالة الخطأ قد تحوي الرابط، وفيه موضع الزبون
      this.logger.warn(`Routing failed: ${error instanceof Error ? error.name : 'unknown'}`)
      return null
    }
  }

  /** الخدمة تشترط تعريف التطبيق بنفسه */
  private get userAgent(): string {
    const { publicUrl } = this.config
    return publicUrl ? `GoldenTouch/1.0 (+${publicUrl})` : 'GoldenTouch/1.0'
  }
}
