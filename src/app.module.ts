import { DynamicModule, Global, Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { randomUUID } from 'crypto';
import { LoggerModule } from 'nestjs-pino';
import { AppointmentsModule } from './appointments/appointments.module';
import { AuthModule } from './auth/auth.module';
import { Clock, SystemClock } from './common/clock';
import { APP_CONFIG, AppConfig } from './config/app-config';
import { CustomersModule } from './customers/customers.module';
import { DealershipsModule } from './dealerships/dealerships.module';
import { DatabaseModule } from './infrastructure/database/database.module';
import { MetricsModule } from './infrastructure/metrics/metrics.module';
import { RateLimitModule } from './infrastructure/rate-limit/rate-limit.module';
import { RedisModule } from './infrastructure/redis/redis.module';

const CORRELATION_ID = /^[A-Za-z0-9._-]{1,128}$/;

@Global()
@Module({})
class CoreModule {
  static forRoot(config: AppConfig): DynamicModule {
    return {
      module: CoreModule,
      providers: [
        { provide: APP_CONFIG, useValue: config },
        { provide: Clock, useClass: SystemClock },
      ],
      exports: [APP_CONFIG, Clock],
    };
  }
}

@Module({})
export class AppModule {
  static forRoot(config: AppConfig): DynamicModule {
    return {
      module: AppModule,
      imports: [
        CoreModule.forRoot(config),
        LoggerModule.forRoot({
          pinoHttp: {
            level: config.logLevel,
            base: { service: 'keyloop-scheduler' },
            genReqId: (req, res) => {
              const header = req.headers['x-correlation-id'];
              const id = typeof header === 'string' && CORRELATION_ID.test(header) ? header : randomUUID();
              res.setHeader('x-correlation-id', id);
              return id;
            },
            redact: ['req.headers.authorization'],
          },
        }),
        ScheduleModule.forRoot(),
        DatabaseModule,
        RedisModule,
        MetricsModule,
        AuthModule,
        RateLimitModule, // after AuthModule: its guard reads req.actor set by the JWT guard
        DealershipsModule,
        CustomersModule,
        AppointmentsModule,
      ],
    };
  }
}
