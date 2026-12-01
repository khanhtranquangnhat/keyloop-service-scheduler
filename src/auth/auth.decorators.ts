import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import { Actor, ActorRole } from './actor';

export const IS_PUBLIC = 'auth:isPublic';
export const ROLES = 'auth:roles';

export const Public = () => SetMetadata(IS_PUBLIC, true);
export const Roles = (...roles: ActorRole[]) => SetMetadata(ROLES, roles);

export const CurrentActor = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): Actor => ctx.switchToHttp().getRequest().actor,
);
