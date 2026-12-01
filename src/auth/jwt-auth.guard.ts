import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { DomainError } from '../common/domain-error';
import { actorFromClaims, ActorRole, TokenClaims } from './actor';
import { IS_PUBLIC, ROLES } from './auth.decorators';

/** Global guard: every route requires a valid token unless marked @Public(). */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwt: JwtService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const targets = [ctx.getHandler(), ctx.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;

    const req = ctx.switchToHttp().getRequest();
    const header: string | undefined = req.headers.authorization;
    const token = header?.startsWith('Bearer ') ? header.slice(7) : undefined;
    if (!token) throw new DomainError('UNAUTHENTICATED', 'Missing bearer token');

    let claims: TokenClaims;
    try {
      claims = await this.jwt.verifyAsync<TokenClaims>(token);
    } catch {
      throw new DomainError('UNAUTHENTICATED', 'Invalid or expired token');
    }
    const actor = actorFromClaims(claims);
    if (!actor) throw new DomainError('UNAUTHENTICATED', 'Token claims are incomplete');

    const roles = this.reflector.getAllAndOverride<ActorRole[] | undefined>(ROLES, targets);
    if (roles && !roles.includes(actor.role)) {
      throw new DomainError('FORBIDDEN', `This operation requires role: ${roles.join(' or ')}`);
    }
    req.actor = actor;
    return true;
  }
}
