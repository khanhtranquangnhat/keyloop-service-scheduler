import { INestApplication, ValidationPipe } from '@nestjs/common';
import { DocumentBuilder, OpenAPIObject, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import { Logger } from 'nestjs-pino';
import { AllExceptionsFilter } from './common/http-exception.filter';

/** Shared by main.ts and the integration tests so both run the same HTTP pipeline. */
export function configureApp(app: INestApplication): void {
  app.useLogger(app.get(Logger));
  // Security headers (DEC-015). Swagger UI loads only external scripts, so the default CSP fits. The service speaks
  // plain HTTP behind TLS termination, so it must not tell browsers to upgrade its own asset URLs to HTTPS.
  app.use(helmet({ contentSecurityPolicy: { directives: { upgradeInsecureRequests: null } } }));
  app.useGlobalPipes(
    new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
  );
  app.useGlobalFilters(new AllExceptionsFilter());
  app.enableShutdownHooks();
  SwaggerModule.setup('docs', app, buildOpenApiDocument(app), { jsonDocumentUrl: 'docs/openapi.json' });
}

/** Single source for the API contract: served at /docs and exported to docs/api/openapi.json. */
export function buildOpenApiDocument(app: INestApplication): OpenAPIObject {
  return SwaggerModule.createDocument(
    app,
    new DocumentBuilder()
      .setTitle('Keyloop Unified Service Scheduler')
      .setDescription('Appointment booking API (Scenario A). See docs/system-design.md.')
      .setVersion('1.0.0')
      .addBearerAuth()
      .build(),
  );
}
