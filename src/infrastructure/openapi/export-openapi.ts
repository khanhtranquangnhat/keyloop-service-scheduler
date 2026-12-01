/** `npm run openapi`: writes docs/api/openapi.json from the code. No database or Redis is needed. */
import { NestFactory } from '@nestjs/core';
import { mkdirSync, writeFileSync } from 'fs';
import { join, resolve } from 'path';
import { AppModule } from '../../app.module';
import { buildOpenApiDocument } from '../../app.setup';
import { loadConfig } from '../../config/app-config';

async function main() {
  const config = loadConfig({
    DATABASE_URL: 'postgres://unused@127.0.0.1:1/unused',
    REDIS_URL: 'redis://127.0.0.1:1',
    JWT_SECRET: 'openapi-export',
    LOG_LEVEL: 'silent',
    NO_SHOW_JOB_ENABLED: 'false',
  });
  const app = await NestFactory.create(AppModule.forRoot(config), { logger: false });
  const outDir = resolve(__dirname, '..', '..', '..', 'docs', 'api');
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, 'openapi.json'), JSON.stringify(buildOpenApiDocument(app), null, 2) + '\n');
  await app.close();
  console.log(`Wrote ${join(outDir, 'openapi.json')}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
