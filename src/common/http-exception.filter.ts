import { ArgumentsHost, Catch, ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import { DomainError } from './domain-error';
import { isTransientInfrastructureError } from './infrastructure-errors';

const CODE_BY_STATUS: Record<number, string> = {
  400: 'VALIDATION_FAILED',
  401: 'UNAUTHENTICATED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  429: 'TOO_MANY_REQUESTS',
};

const RETRY_AFTER_SECONDS = 1;

/** Consistent error body; never leaks SQL, constraint names or stack traces. */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('Errors');

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const req = ctx.getRequest();
    const res = ctx.getResponse();
    const correlationId: string | undefined = req.id;

    let status = 500;
    let body: { code: string; message: string; details?: unknown };

    if (exception instanceof DomainError) {
      status = exception.httpStatus;
      body = { code: exception.code, message: exception.message, details: exception.details };
    } else if (exception instanceof HttpException) {
      status = exception.getStatus();
      const response = exception.getResponse() as { message?: unknown } | string;
      const message = typeof response === 'string' ? response : response.message;
      body = {
        code: CODE_BY_STATUS[status] ?? 'HTTP_ERROR',
        message: Array.isArray(message) ? 'Request validation failed' : String(message ?? exception.message),
        details: Array.isArray(message) ? { violations: message } : undefined,
      };
    } else if (isTransientInfrastructureError(exception)) {
      status = 503;
      body = { code: 'SERVICE_UNAVAILABLE', message: 'The service is busy, please retry shortly' };
      res.setHeader('Retry-After', String(RETRY_AFTER_SECONDS));
    } else {
      body = { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred' };
    }

    if (status === 503) {
      this.logger.warn({ err: (exception as Error).message, correlationId }, 'Transient infrastructure error');
    } else if (status >= 500) {
      this.logger.error({ err: exception, correlationId }, 'Unhandled error');
    }
    res.status(status).json({ error: body, correlationId });
  }
}
