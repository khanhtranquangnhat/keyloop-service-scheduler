import { ExecutionContext, Module, SetMetadata } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { Actor } from '../../auth/actor';
import { APP_CONFIG, AppConfig } from '../../config/app-config';

const BOOKING_RATE_LIMIT = 'bookingRateLimit';

/** Marks an endpoint that gets the stricter booking limit (BOOKING_RATE_LIMIT_MAX) instead of RATE_LIMIT_MAX. */
export const BookingRateLimit = () => SetMetadata(BOOKING_RATE_LIMIT, true);

const isBookingEndpoint = (ctx: ExecutionContext): boolean =>
  Reflect.getMetadata(BOOKING_RATE_LIMIT, ctx.getHandler()) === true;

/** Authenticated calls are counted per user (so users behind one NAT do not share a budget); others per IP. */
function tracker(req: { actor?: Actor; ip?: string }): string {
  const actor = req.actor;
  if (actor?.role === 'customer') return `customer:${actor.customerId}`;
  if (actor?.role === 'staff') return `staff:${actor.staffId}`;
  return `ip:${req.ip ?? 'unknown'}`;
}

/**
 * Rate limiting (DEC-015): a fixed window of RATE_LIMIT_TTL_MS per caller and endpoint, answered with
 * 429 + Retry-After. Counters live in process memory, so with N instances the effective limit is up to N x.
 * Must be imported after AuthModule so the JWT guard has already attached `req.actor`.
 */
@Module({
  imports: [
    ThrottlerModule.forRootAsync({
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig) => ({
        throttlers: [
          {
            name: 'default',
            ttl: config.rateLimitTtlMs,
            limit: (ctx: ExecutionContext) => (isBookingEndpoint(ctx) ? config.bookingRateLimitMax : config.rateLimitMax),
          },
        ],
        skipIf: () => !config.rateLimitEnabled,
        errorMessage: 'Too many requests, please retry after the time given in Retry-After',
        getTracker: (req) => tracker(req),
      }),
    }),
  ],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class RateLimitModule {}
