import './tracing';
import { NestFactory } from '@nestjs/core';
import { Pool } from 'pg';
import { AppModule } from './app.module';
import { configureApp } from './app.setup';
import { loadConfig } from './config/app-config';
import { PG_POOL } from './infrastructure/database/database.module';
import { runMigrations } from './infrastructure/database/migrator';

async function bootstrap() {
  const config = loadConfig();
  const app = await NestFactory.create(AppModule.forRoot(config), { bufferLogs: true });
  configureApp(app);

  if (config.runMigrations) {
    await runMigrations(app.get<Pool>(PG_POOL));
  }
  await app.listen(config.port);
}

void bootstrap();
