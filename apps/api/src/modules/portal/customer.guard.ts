import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common'
import type { Request, Response } from 'express'
import { AppConfig } from '../../config/app-config'
import { clearedPortalCookie, PORTAL_COOKIE } from './portal.session'
import { PortalSession, PortalSessionService } from './portal-session.service'

export type PortalRequest = Request & { portal?: PortalSession }

/** جلسة الزبون من كوكيه وحده: لا يقرأ كوكي الطاقم ولا ترويسة Authorization */
@Injectable()
export class CustomerGuard implements CanActivate {
  constructor(
    private readonly sessions: PortalSessionService,
    private readonly config: AppConfig,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const http = context.switchToHttp()
    const request = http.getRequest<PortalRequest>()
    const token = (request.cookies as Record<string, unknown> | undefined)?.[PORTAL_COOKIE]
    const session = await this.sessions.resolve(token)
    if (!session) {
      if (token) {
        http
          .getResponse<Response>()
          .clearCookie(PORTAL_COOKIE, clearedPortalCookie(this.config.isProduction))
      }
      throw new UnauthorizedException('سجّل الدخول أولاً')
    }
    request.portal = session
    return true
  }
}
