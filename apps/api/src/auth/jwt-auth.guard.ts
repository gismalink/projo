import { ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';

@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {
  async canActivate(context: ExecutionContext) {
    const authenticated = await super.canActivate(context);
    const { user } = context.switchToHttp().getRequest();
    if (!user?.workspaceBound) throw new UnauthorizedException('Exchange the identity token at /auth/session');
    return authenticated === true;
  }
}
