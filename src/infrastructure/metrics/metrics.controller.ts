import { Controller, Get, Header } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { Public } from '../../auth/auth.decorators';
import { MetricsService } from './metrics.service';

@ApiExcludeController()
@SkipThrottle() // health probes and Prometheus scrapes must never be rate limited
@Controller()
export class MetricsController {
  constructor(private readonly metrics: MetricsService) {}

  @Public()
  @Get('metrics')
  @Header('Content-Type', 'text/plain; version=0.0.4')
  async metricsText(): Promise<string> {
    return this.metrics.registry.metrics();
  }

  @Public()
  @Get('health')
  health() {
    return { status: 'ok' };
  }
}
