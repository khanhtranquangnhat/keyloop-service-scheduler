import { Inject, Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { APP_CONFIG, AppConfig } from '../config/app-config';
import { AppointmentLifecycleService } from './appointment-lifecycle.service';

/** FR-009: checks for overdue appointments every 15 minutes. */
@Injectable()
export class NoShowScheduler {
  private readonly logger = new Logger(NoShowScheduler.name);

  constructor(
    private readonly lifecycle: AppointmentLifecycleService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  @Cron('*/15 * * * *', { name: 'no-show-sweep' })
  async run(): Promise<void> {
    if (!this.config.noShowJobEnabled) return;
    try {
      await this.lifecycle.markNoShows();
    } catch (err) {
      this.logger.error({ err }, 'No-show sweep failed; it will retry on the next run');
    }
  }
}
