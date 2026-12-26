import { ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common'
import { Reflector } from '@nestjs/core'
import { AuthGuard } from '@nestjs/passport'
import { IS_CUSTOMER_KEY, IS_PUBLIC_KEY } from '../decorators/public.decorator'

/** حارس عام على كل المسارات إلا المعلَّمة بـ @Public() أو @CustomerRoute() (لها حارس جلسة الزبون) */
@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {
  constructor(private readonly reflector: Reflector) {
    super()
  }

  canActivate(context: ExecutionContext) {
    const targets = [context.getHandler(), context.getClass()]
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, targets)) return true
    if (this.reflector.getAllAndOverride<boolean>(IS_CUSTOMER_KEY, targets)) return true
    return super.canActivate(context)
  }

  handleRequest<TUser>(err: unknown, user: TUser | false): TUser {
    if (err instanceof UnauthorizedException) throw err
    if (err || !user) throw new UnauthorizedException('يجب تسجيل الدخول أولاً')
    return user
  }
}
